import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Writable } from 'node:stream';
import { CLIENT_ID, TAREFA, USER_POOL_ID, buildCabecalhos, createCenario } from './apoio.js';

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
};

interface Metadados {
  statusCode: number;
  headers: Record<string, string>;
}

type HandlerEmFluxo = (evento: unknown, saida: Writable, contexto: unknown) => Promise<void>;

function createSaida(): { saida: Writable; readTexto: () => string } {
  const partes: Buffer[] = [];
  const saida = new Writable({
    write(parte: Buffer, _codificacao, concluir) {
      partes.push(parte);
      concluir();
    },
  });
  return { saida, readTexto: () => Buffer.concat(partes).toString('utf8') };
}

describe('handler da Lambda', () => {
  const metadados: Metadados[] = [];

  beforeEach(() => {
    vi.resetModules();
    metadados.length = 0;
    vi.stubGlobal('awslambda', {
      streamifyResponse: (handler: HandlerEmFluxo) => handler,
      HttpResponseStream: {
        from: (saida: Writable, recebidos: Metadados) => {
          metadados.push(recebidos);
          return saida;
        },
      },
    });
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('atende o evento da Function URL em fluxo, com o mesmo aplicativo', async () => {
    vi.stubEnv('COGNITO_USER_POOL_ID', USER_POOL_ID);
    vi.stubEnv('COGNITO_CLIENT_ID', CLIENT_ID);
    vi.stubEnv('ORIGEM_DO_FRONTEND', 'https://viagens.exemplo.com');
    const { handler } = (await import('../src/lambda.js')) as unknown as {
      handler: HandlerEmFluxo;
    };
    const { saida, readTexto } = createSaida();
    await handler(EVENTO, saida, {});
    expect(metadados[0]?.statusCode).toBe(401);
    expect(JSON.parse(readTexto())).toMatchObject({ erro: { tipo: 'nao_autenticado' } });
  });

  it('repassa o fluxo da mensagem até o resumo', async () => {
    const { streamHandle } = await import('@hono/aws-lambda');
    const { app, linhas } = createCenario();
    const { saida, readTexto } = createSaida();
    const caminho = `/tarefas/${TAREFA}/mensagens`;
    const evento = {
      ...EVENTO,
      rawPath: caminho,
      headers: { ...EVENTO.headers, ...buildCabecalhos(), accept: 'text/event-stream' },
      body: '{"pergunta":"Barco hoje?"}',
      requestContext: {
        ...EVENTO.requestContext,
        http: { ...EVENTO.requestContext.http, path: caminho },
      },
    };
    await (streamHandle(app) as unknown as HandlerEmFluxo)(evento, saida, {});
    expect(metadados[0]).toMatchObject({
      statusCode: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    });
    expect(readTexto()).toContain('"etapa"');
    expect(readTexto()).toContain('"fim"');
    expect(linhas).toHaveLength(1);
  });

  it('não inicia com configuração inválida', async () => {
    vi.stubEnv('COGNITO_USER_POOL_ID', '');
    vi.stubEnv('COGNITO_CLIENT_ID', CLIENT_ID);
    await expect(import('../src/lambda.js')).rejects.toThrow(
      'Configuração inválida: COGNITO_USER_POOL_ID é obrigatório.',
    );
  });
});
