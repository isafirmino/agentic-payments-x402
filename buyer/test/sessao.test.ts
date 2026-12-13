import type { AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { describe, expect, it } from 'vitest';
import {
  DURACAO_DA_SESSAO_SEGUNDOS,
  NOME_DA_SESSAO,
  assumeRolePagamento,
  buildArnDaRole,
} from '../src/sessao.js';
import type { ClienteSts } from '../src/sessao.js';

const CONTA = '123456789012';
const EXPIRACAO = new Date('2026-12-14T00:15:00Z');

interface StsFalso extends ClienteSts {
  pedidos: (GetCallerIdentityCommand | AssumeRoleCommand)[];
  conta: string | undefined;
  credenciais: Record<string, unknown> | undefined;
  falha: Error | undefined;
}

function createStsFalso(): StsFalso {
  const sts: StsFalso = {
    pedidos: [],
    conta: CONTA,
    credenciais: {
      AccessKeyId: 'ASIAFALSO',
      SecretAccessKey: 'segredo-falso',
      SessionToken: 'token-falso',
      Expiration: EXPIRACAO,
    },
    falha: undefined,
    send(comando: GetCallerIdentityCommand | AssumeRoleCommand) {
      sts.pedidos.push(comando);
      if (sts.falha !== undefined) {
        return Promise.reject(sts.falha);
      }
      return Promise.resolve(
        'RoleArn' in comando.input
          ? { $metadata: {}, Credentials: sts.credenciais }
          : { $metadata: {}, Account: sts.conta },
      );
    },
  } as StsFalso;
  return sts;
}

describe('buildArnDaRole', () => {
  it('monta o ARN da role de pagamento na conta da sessão', () => {
    expect(buildArnDaRole(CONTA)).toBe(`arn:aws:iam::${CONTA}:role/AgenticPayments-Pagamento`);
  });
});

describe('assumeRolePagamento', () => {
  it('assume a role de pagamento da própria conta por 15 minutos', async () => {
    const sts = createStsFalso();
    await expect(assumeRolePagamento(sts)).resolves.toEqual({
      ok: true,
      credenciais: {
        accessKeyId: 'ASIAFALSO',
        secretAccessKey: 'segredo-falso',
        sessionToken: 'token-falso',
        expiration: EXPIRACAO,
      },
    });
    expect(sts.pedidos[1]?.input).toEqual({
      RoleArn: buildArnDaRole(CONTA),
      RoleSessionName: NOME_DA_SESSAO,
      DurationSeconds: DURACAO_DA_SESSAO_SEGUNDOS,
    });
    expect(DURACAO_DA_SESSAO_SEGUNDOS).toBe(900);
  });

  it.each([undefined, '12345', 'conta-falsa'])('recusa conta inválida %s', async (conta) => {
    const sts = createStsFalso();
    sts.conta = conta;
    await expect(assumeRolePagamento(sts)).resolves.toEqual({
      ok: false,
      erro: 'O STS não devolveu a conta AWS da sessão.',
    });
    expect(sts.pedidos).toHaveLength(1);
  });

  it.each([
    undefined,
    { AccessKeyId: 'A', SecretAccessKey: 'B', SessionToken: 'C' },
    { AccessKeyId: 'A', SecretAccessKey: 'B', Expiration: EXPIRACAO },
    { AccessKeyId: 'A', SessionToken: 'C', Expiration: EXPIRACAO },
    { SecretAccessKey: 'B', SessionToken: 'C', Expiration: EXPIRACAO },
  ])('recusa credenciais incompletas', async (credenciais) => {
    const sts = createStsFalso();
    sts.credenciais = credenciais;
    await expect(assumeRolePagamento(sts)).resolves.toEqual({
      ok: false,
      erro: 'O STS não devolveu as credenciais da role de pagamento.',
    });
  });

  it.each([
    [
      'AccessDenied',
      'Sem permissão para assumir a role de pagamento: confira o contexto pagadorLocal do deploy.',
    ],
    [
      'AccessDeniedException',
      'Sem permissão para assumir a role de pagamento: confira o contexto pagadorLocal do deploy.',
    ],
    ['ExpiredToken', 'A sessão AWS expirou: entre de novo com o SSO.'],
    ['ExpiredTokenException', 'A sessão AWS expirou: entre de novo com o SSO.'],
    ['CredentialsProviderError', 'Sem credenciais AWS: entre com o SSO e ative o perfil.'],
    ['ThrottlingException', 'Falha ao consultar o STS (ThrottlingException).'],
  ])('traduz a falha %s sem repassar a mensagem do SDK', async (nome, mensagem) => {
    const sts = createStsFalso();
    const falha = new Error(`User: arn:aws:sts::${CONTA}:assumed-role/x/y is not authorized`);
    falha.name = nome;
    sts.falha = falha;
    await expect(assumeRolePagamento(sts)).resolves.toEqual({ ok: false, erro: mensagem });
  });
});
