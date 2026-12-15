import { describe, expect, it, vi } from 'vitest';
import { createHandlerDoBuyer } from '../src/lambda.js';
import { TAMANHO_MAXIMO_DO_CORPO, createServico } from '../src/servico.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

describe('handler Lambda do buyer', () => {
  it('encaminha pedidos de Function URL com host da AWS e bloqueia cabeçalhos de navegador', async () => {
    const servico = createServico({
      porta: 3001,
      sellerUrl: 'https://seller.exemplo',
      payTo: '0x1111111111111111111111111111111111111111',
      carteira: {
        keyId: 'alias/agentic-payments-buyer',
        endereco: '0x2222222222222222222222222222222222222222',
      },
      consulta: {
        isAutorizacaoUsada: vi.fn(),
        getHashDaAutorizacao: vi.fn(),
        getUsoAposVencimento: vi.fn(),
      },
      getAcesso: () => Promise.resolve({ ok: false, erro: 'Sem acesso.' }),
      aceitarQualquerHost: true,
    });
    const handler = createHandlerDoBuyer(() => Promise.resolve(servico));

    const foraDoContrato = await handler({
      rawPath: '/desconhecido',
      headers: { host: 'exemplo.lambda-url.us-east-1.on.aws' },
      requestContext: { http: { method: 'GET' } },
    });
    expect(foraDoContrato.statusCode).toBe(404);

    const doNavegador = await handler({
      rawPath: `/tarefas/${TAREFA_ID}`,
      headers: {
        host: 'exemplo.lambda-url.us-east-1.on.aws',
        origin: 'https://site.exemplo',
      },
      requestContext: { http: { method: 'GET' } },
    });
    expect(doNavegador.statusCode).toBe(403);

    const comSecFetch = await handler({
      rawPath: `/tarefas/${TAREFA_ID}`,
      headers: {
        host: 'exemplo.lambda-url.us-east-1.on.aws',
        'sec-fetch-site': 'cross-site',
      },
      requestContext: { http: { method: 'GET' } },
    });
    expect(comSecFetch.statusCode).toBe(403);

    const semAcesso = await handler({
      rawPath: `/tarefas/${TAREFA_ID}`,
      headers: { host: 'exemplo.lambda-url.us-east-1.on.aws' },
      requestContext: { http: { method: 'GET' } },
    });
    expect(semAcesso.statusCode).toBe(503);
  });

  it('decodifica corpo base64 e recusa corpos acima do limite de 8 KB', async () => {
    const pedidos: { metodo: string; texto: string; url: string }[] = [];
    const handler = createHandlerDoBuyer(() =>
      Promise.resolve(async (pedido: Request) => {
        pedidos.push({
          metodo: pedido.method,
          texto: await pedido.text(),
          url: pedido.url,
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const ok = await handler({
      rawPath: `/tarefas/${TAREFA_ID}/compras`,
      rawQueryString: 'teste=1',
      headers: {
        host: 'exemplo.lambda-url.us-east-1.on.aws',
        'content-type': 'application/json',
      },
      body: Buffer.from(JSON.stringify({ rota: 'agenda', consulta: {} })).toString('base64'),
      isBase64Encoded: true,
      requestContext: { http: { method: 'POST' } },
    });
    expect(ok.statusCode).toBe(200);
    expect(pedidos[0]).toEqual({
      metodo: 'POST',
      texto: '{"rota":"agenda","consulta":{}}',
      url: `https://buyer.internal/tarefas/${TAREFA_ID}/compras?teste=1`,
    });

    const grande = await handler({
      rawPath: `/tarefas/${TAREFA_ID}/compras`,
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(TAMANHO_MAXIMO_DO_CORPO + 1),
      requestContext: { http: { method: 'POST' } },
    });
    expect(grande.statusCode).toBe(413);
  });

  it('devolve 503 no contrato JSON se a inicialização falhar e suporta corpo UTF-8 com host vazio', async () => {
    const handlerFalhando = createHandlerDoBuyer(() => Promise.reject(new Error('KMS fora')));
    const erro = await handlerFalhando({
      headers: { host: '' },
      requestContext: { http: { method: 'POST', path: `tarefas/${TAREFA_ID}/compras` } },
      body: '{"rota":"agenda","consulta":{}}',
    });
    expect(erro.statusCode).toBe(503);
    expect(JSON.parse(erro.body)).toMatchObject({
      erro: { tipo: 'indisponivel', motivo: 'interno' },
    });
  });
});
