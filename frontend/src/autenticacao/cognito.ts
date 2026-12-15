import { z } from 'zod';
import type { ConfigDoFrontend } from '../config.js';
import { consumeEstadoPendente } from './pkce.js';
import type { ArmazenamentoDeSessao, Segredos } from './pkce.js';

export type MotivoDoLogin =
  'recusado' | 'estado_invalido' | 'sem_resposta' | 'recusada' | 'invalida';

export type ResultadoDoLogin =
  { ok: true; token: string } | { ok: false; motivo: MotivoDoLogin; mensagem: string };

export interface DadosDaTroca {
  readonly urlDeLogin: string;
  readonly clientId: string;
  readonly codigo: string;
  readonly verificador: string;
  readonly urlDeRetorno: string;
}

export type FetchHttp = (entrada: string, opcoes: RequestInit) => Promise<Response>;

const PRAZO_DA_TROCA_MS = 30_000;
const FORMATO_DO_CODIGO = /^[\x21-\x7e]{1,2048}$/;

export const MENSAGENS_DO_LOGIN: Record<MotivoDoLogin, string> = {
  recusado: 'O Cognito não concluiu o login. Tente entrar novamente.',
  estado_invalido:
    'A confirmação de segurança do login expirou ou não corresponde a esta aba. Tente entrar novamente.',
  sem_resposta:
    'Não foi possível falar com o Cognito para concluir o login. Confira a conexão e tente novamente.',
  recusada:
    'O Cognito recusou a conclusão do login. Confira a configuração do aplicativo e tente novamente.',
  invalida: 'O Cognito respondeu ao login fora do formato esperado.',
};

const esquemaDoToken = z.object({
  access_token: z.string().min(1),
  token_type: z.string().refine((tipo) => tipo.toLowerCase() === 'bearer'),
});

export function buildUrlDeRetorno(origem: string): string {
  return new URL('/entrar', origem).href;
}

export function buildUrlDeSaidaPadrao(origem: string): string {
  return new URL('/', origem).href;
}

export function buildUrlDeEntrada(
  config: Pick<ConfigDoFrontend, 'urlDeLogin' | 'clientId'>,
  segredos: Segredos,
  urlDeRetorno: string,
): string {
  const url = new URL('/oauth2/authorize', config.urlDeLogin);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: urlDeRetorno,
    scope: 'openid',
    state: segredos.state,
    code_challenge: segredos.desafio,
    code_challenge_method: 'S256',
  }).toString();
  return url.href;
}

export function buildUrlDeSaida(
  config: Pick<ConfigDoFrontend, 'urlDeLogin' | 'clientId'>,
  urlDeSaida: string,
): string {
  const url = new URL('/logout', config.urlDeLogin);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    logout_uri: urlDeSaida,
  }).toString();
  return url.href;
}

function createErroDoLogin(motivo: MotivoDoLogin): ResultadoDoLogin {
  return { ok: false, motivo, mensagem: MENSAGENS_DO_LOGIN[motivo] };
}

export async function exchangeCodigo(
  enviar: FetchHttp,
  dados: DadosDaTroca,
): Promise<ResultadoDoLogin> {
  const url = new URL('/oauth2/token', dados.urlDeLogin).href;
  const corpo = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: dados.clientId,
    code: dados.codigo,
    redirect_uri: dados.urlDeRetorno,
    code_verifier: dados.verificador,
  }).toString();

  let resposta: Response;
  try {
    resposta = await enviar(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corpo,
      redirect: 'error',
      signal: AbortSignal.timeout(PRAZO_DA_TROCA_MS),
    });
  } catch {
    return createErroDoLogin('sem_resposta');
  }

  if (resposta.status >= 400 && resposta.status < 500) {
    return createErroDoLogin('recusada');
  }
  if (resposta.status !== 200) {
    return createErroDoLogin('invalida');
  }

  let json: unknown;
  try {
    json = await resposta.json();
  } catch {
    return createErroDoLogin('invalida');
  }

  const analisado = esquemaDoToken.safeParse(json);
  if (!analisado.success) {
    return createErroDoLogin('invalida');
  }

  return { ok: true, token: analisado.data.access_token };
}

function parseParametrosDoRetorno(
  parametros: URLSearchParams,
  stateEsperado: string,
): { ok: true; codigo: string } | { ok: false; motivo: 'estado_invalido' | 'recusado' } {
  const states = parametros.getAll('state');
  if (states.length !== 1 || states[0] !== stateEsperado) {
    return { ok: false, motivo: 'estado_invalido' };
  }

  const codigos = parametros.getAll('code');
  const codigo = codigos[0] ?? '';
  const valido = !parametros.has('error') && codigos.length === 1 && FORMATO_DO_CODIGO.test(codigo);
  return valido ? { ok: true, codigo } : { ok: false, motivo: 'recusado' };
}

export async function processRetorno(
  parametros: URLSearchParams,
  armazenamento: ArmazenamentoDeSessao,
  enviar: FetchHttp,
  config: Pick<ConfigDoFrontend, 'urlDeLogin' | 'clientId'>,
  urlDeRetorno: string,
): Promise<ResultadoDoLogin> {
  const estadoPendente = consumeEstadoPendente(armazenamento);
  if (estadoPendente === null) {
    return createErroDoLogin('estado_invalido');
  }

  const retorno = parseParametrosDoRetorno(parametros, estadoPendente.state);
  if (!retorno.ok) {
    return createErroDoLogin(retorno.motivo);
  }

  return exchangeCodigo(enviar, {
    urlDeLogin: config.urlDeLogin,
    clientId: config.clientId,
    codigo: retorno.codigo,
    verificador: estadoPendente.verificador,
    urlDeRetorno,
  });
}
