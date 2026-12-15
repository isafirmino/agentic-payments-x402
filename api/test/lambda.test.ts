import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { handler as Handler } from '../src/lambda.js';
import { CLIENT_ID, USER_POOL_ID } from './apoio.js';

const EVENTO = {
  version: '2.0',
  routeKey: '$default',
  rawPath: '/tarefas',
  rawQueryString: '',
  headers: { 'content-type': 'application/json', host: 'api.exemplo.com' },
  body: '{"teto":"0,05"}',
  isBase64Encoded: false,
  requestContext: {
    domainName: 'api.exemplo.com',
    http: { method: 'POST', path: '/tarefas', protocol: 'HTTP/1.1', sourceIp: '192.0.2.1' },
  },
} as unknown as Parameters<typeof Handler>[0];

describe('handler da Lambda', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('atende o evento do API Gateway com o mesmo aplicativo', async () => {
    vi.stubEnv('COGNITO_USER_POOL_ID', USER_POOL_ID);
    vi.stubEnv('COGNITO_CLIENT_ID', CLIENT_ID);
    vi.stubEnv('ORIGEM_DO_FRONTEND', 'https://viagens.exemplo.com');
    const { handler } = await import('../src/lambda.js');
    const resposta = await handler(EVENTO);
    expect(resposta.statusCode).toBe(401);
    expect(JSON.parse(resposta.body)).toMatchObject({ erro: { tipo: 'nao_autenticado' } });
  });

  it('não inicia com configuração inválida', async () => {
    vi.stubEnv('COGNITO_USER_POOL_ID', '');
    vi.stubEnv('COGNITO_CLIENT_ID', CLIENT_ID);
    await expect(import('../src/lambda.js')).rejects.toThrow(
      'Configuração inválida: COGNITO_USER_POOL_ID é obrigatório.',
    );
  });
});
