import { AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import type { AssumeRoleCommandOutput, GetCallerIdentityCommandOutput } from '@aws-sdk/client-sts';
import { NOME_DA_ROLE } from './config.js';

export const NOME_DA_SESSAO = 'agentic-payments-compra';
export const DURACAO_DA_SESSAO_SEGUNDOS = 900;

const CONTA_AWS = /^\d{12}$/;

const MENSAGENS_DE_FALHA: Record<string, string> = {
  AccessDenied:
    'Sem permissão para assumir a role de pagamento: confira o contexto pagadorLocal do deploy.',
  AccessDeniedException:
    'Sem permissão para assumir a role de pagamento: confira o contexto pagadorLocal do deploy.',
  ExpiredToken: 'A sessão AWS expirou: entre de novo com o SSO.',
  ExpiredTokenException: 'A sessão AWS expirou: entre de novo com o SSO.',
  CredentialsProviderError: 'Sem credenciais AWS: entre com o SSO e ative o perfil.',
};

export interface ClienteSts {
  send(comando: GetCallerIdentityCommand): Promise<GetCallerIdentityCommandOutput>;
  send(comando: AssumeRoleCommand): Promise<AssumeRoleCommandOutput>;
}

export interface Credenciais {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration: Date;
}

export type ResultadoSessao = { ok: true; credenciais: Credenciais } | { ok: false; erro: string };

export function getMensagemDeFalhaDoSts(erro: unknown): string {
  const nome = erro instanceof Error ? erro.name : 'desconhecida';
  return MENSAGENS_DE_FALHA[nome] ?? `Falha ao consultar o STS (${nome}).`;
}

export function buildArnDaRole(conta: string): string {
  return `arn:aws:iam::${conta}:role/${NOME_DA_ROLE}`;
}

export async function assumeRolePagamento(sts: ClienteSts): Promise<ResultadoSessao> {
  try {
    const { Account: conta } = await sts.send(new GetCallerIdentityCommand({}));
    if (conta === undefined || !CONTA_AWS.test(conta)) {
      return { ok: false, erro: 'O STS não devolveu a conta AWS da sessão.' };
    }
    const { Credentials: credenciais } = await sts.send(
      new AssumeRoleCommand({
        RoleArn: buildArnDaRole(conta),
        RoleSessionName: NOME_DA_SESSAO,
        DurationSeconds: DURACAO_DA_SESSAO_SEGUNDOS,
      }),
    );
    if (
      credenciais?.AccessKeyId === undefined ||
      credenciais.SecretAccessKey === undefined ||
      credenciais.SessionToken === undefined ||
      credenciais.Expiration === undefined
    ) {
      return { ok: false, erro: 'O STS não devolveu as credenciais da role de pagamento.' };
    }
    return {
      ok: true,
      credenciais: {
        accessKeyId: credenciais.AccessKeyId,
        secretAccessKey: credenciais.SecretAccessKey,
        sessionToken: credenciais.SessionToken,
        expiration: credenciais.Expiration,
      },
    };
  } catch (erro) {
    return { ok: false, erro: getMensagemDeFalhaDoSts(erro) };
  }
}

export const RENOVAR_ANTES_DE_EXPIRAR_MS = 5 * 60 * 1000;

export type ObterSessao = () => Promise<ResultadoSessao>;

export function createSessaoRenovavel(
  assumir: ObterSessao,
  agora: () => number = Date.now,
): ObterSessao {
  let atual: Credenciais | undefined;
  let pendente: Promise<ResultadoSessao> | undefined;
  return () => {
    if (atual !== undefined && atual.expiration.getTime() - agora() > RENOVAR_ANTES_DE_EXPIRAR_MS) {
      return Promise.resolve({ ok: true, credenciais: atual });
    }
    pendente ??= assumir()
      .catch((erro: unknown): ResultadoSessao => ({
        ok: false,
        erro: getMensagemDeFalhaDoSts(erro),
      }))
      .then((resultado) => {
        atual = resultado.ok ? resultado.credenciais : undefined;
        return resultado;
      })
      .finally(() => {
        pendente = undefined;
      });
    return pendente;
  };
}
