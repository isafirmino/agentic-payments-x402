import { z } from 'zod';
import type { ConfigDoFrontend } from '../config.js';

export type FetchHttp = (entrada: string, opcoes: RequestInit) => Promise<Response>;

export type TipoDeDesafio = 'nova_senha' | 'codigo';

export interface Desafio {
  readonly tipo: TipoDeDesafio;
  readonly sessao: string;
  readonly usuario: string;
}

export type MotivoDoLogin =
  | 'credenciais'
  | 'sessao_vencida'
  | 'senha_recusada'
  | 'codigo_recusado'
  | 'redefinir_senha'
  | 'muitas_tentativas'
  | 'etapa_desconhecida'
  | 'sem_resposta'
  | 'invalida';

export type ResultadoDoLogin =
  | { ok: true; token: string }
  | { ok: false; motivo: 'desafio'; desafio: Desafio }
  | { ok: false; motivo: MotivoDoLogin; mensagem: string };

type ConfigDoLogin = Pick<ConfigDoFrontend, 'urlDoCognito' | 'clientId'>;

const PRAZO_DO_LOGIN_MS = 30_000;

export const MENSAGENS_DO_LOGIN: Record<MotivoDoLogin, string> = {
  credenciais:
    'E-mail ou senha não conferem. Se você errou várias vezes, espere alguns minutos e tente de novo.',
  sessao_vencida: 'O tempo para concluir a entrada acabou. Informe seu e-mail e senha de novo.',
  senha_recusada:
    'Essa senha não foi aceita. Use 12 caracteres ou mais, com maiúscula, minúscula, número e símbolo.',
  codigo_recusado: 'O código não confere. Espere o próximo código do aplicativo e tente de novo.',
  redefinir_senha: 'Sua senha precisa ser redefinida. Fale com quem enviou o seu convite.',
  muitas_tentativas: 'Foram muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
  etapa_desconhecida:
    'Sua conta pede uma etapa que esta página não tem. Fale com quem enviou o seu convite.',
  sem_resposta: 'Não foi possível falar com o serviço de login. Confira a conexão e tente de novo.',
  invalida: 'O serviço de login respondeu de um jeito inesperado. Tente de novo em instantes.',
};

const MOTIVOS_POR_ERRO: Readonly<Record<string, MotivoDoLogin>> = {
  NotAuthorizedException: 'credenciais',
  UserNotFoundException: 'credenciais',
  InvalidPasswordException: 'senha_recusada',
  PasswordHistoryPolicyViolationException: 'senha_recusada',
  CodeMismatchException: 'codigo_recusado',
  ExpiredCodeException: 'codigo_recusado',
  PasswordResetRequiredException: 'redefinir_senha',
  TooManyRequestsException: 'muitas_tentativas',
  LimitExceededException: 'muitas_tentativas',
};

const DESAFIOS: Readonly<Record<string, TipoDeDesafio>> = {
  NEW_PASSWORD_REQUIRED: 'nova_senha',
  SOFTWARE_TOKEN_MFA: 'codigo',
};

const esquemaDoSucesso = z.object({
  AuthenticationResult: z.object({
    AccessToken: z.string().min(1),
    TokenType: z.literal('Bearer'),
  }),
});

const esquemaDoDesafio = z.object({
  ChallengeName: z.string(),
  Session: z.string().min(1),
  ChallengeParameters: z.object({ USER_ID_FOR_SRP: z.string().min(1).optional() }).default({}),
});

const esquemaDoErro = z.object({ __type: z.string() });

function createFalha(motivo: MotivoDoLogin): ResultadoDoLogin {
  return { ok: false, motivo, mensagem: MENSAGENS_DO_LOGIN[motivo] };
}

function classifyErro(corpo: unknown): MotivoDoLogin {
  const erro = esquemaDoErro.safeParse(corpo);
  const nome = erro.success ? (erro.data.__type.split('#').at(-1) ?? '') : '';
  return MOTIVOS_POR_ERRO[nome] ?? 'invalida';
}

function readDesafio(corpo: unknown, usuario: string): ResultadoDoLogin {
  const analisado = esquemaDoDesafio.safeParse(corpo);
  if (!analisado.success) {
    return createFalha('invalida');
  }
  const tipo = DESAFIOS[analisado.data.ChallengeName];
  if (tipo === undefined) {
    return createFalha('etapa_desconhecida');
  }
  return {
    ok: false,
    motivo: 'desafio',
    desafio: {
      tipo,
      sessao: analisado.data.Session,
      usuario: analisado.data.ChallengeParameters.USER_ID_FOR_SRP ?? usuario,
    },
  };
}

async function sendAoCognito(
  enviar: FetchHttp,
  config: ConfigDoLogin,
  operacao: 'InitiateAuth' | 'RespondToAuthChallenge',
  corpo: object,
  usuario: string,
): Promise<ResultadoDoLogin> {
  let resposta: Response;
  let json: unknown;
  try {
    resposta = await enviar(`${config.urlDoCognito}/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${operacao}`,
      },
      body: JSON.stringify({ ClientId: config.clientId, ...corpo }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(PRAZO_DO_LOGIN_MS),
    });
  } catch {
    return createFalha('sem_resposta');
  }
  try {
    json = await resposta.json();
  } catch {
    return createFalha('invalida');
  }
  if (resposta.status !== 200) {
    return createFalha(classifyErro(json));
  }
  const sucesso = esquemaDoSucesso.safeParse(json);
  return sucesso.success
    ? { ok: true, token: sucesso.data.AuthenticationResult.AccessToken }
    : readDesafio(json, usuario);
}

export function startLogin(
  enviar: FetchHttp,
  config: ConfigDoLogin,
  email: string,
  senha: string,
): Promise<ResultadoDoLogin> {
  return sendAoCognito(
    enviar,
    config,
    'InitiateAuth',
    { AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: email, PASSWORD: senha } },
    email,
  );
}

export async function answerDesafio(
  enviar: FetchHttp,
  config: ConfigDoLogin,
  desafio: Desafio,
  resposta: string,
): Promise<ResultadoDoLogin> {
  const novaSenha = desafio.tipo === 'nova_senha';
  const resultado = await sendAoCognito(
    enviar,
    config,
    'RespondToAuthChallenge',
    {
      ChallengeName: novaSenha ? 'NEW_PASSWORD_REQUIRED' : 'SOFTWARE_TOKEN_MFA',
      Session: desafio.sessao,
      ChallengeResponses: {
        USERNAME: desafio.usuario,
        [novaSenha ? 'NEW_PASSWORD' : 'SOFTWARE_TOKEN_MFA_CODE']: resposta,
      },
    },
    desafio.usuario,
  );
  return !resultado.ok && resultado.motivo === 'credenciais'
    ? createFalha('sessao_vencida')
    : resultado;
}
