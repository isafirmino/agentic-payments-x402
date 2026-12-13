import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { OFERTAS } from '../src/ofertas.js';
import { toJsonSchema } from '../src/parametros.js';
import { buildPagamento, createFacilitador } from '../src/x402.js';
import { createApp } from '../src/app.js';
import {
  ASSINATURA_FALSA,
  TRANSACAO,
  buildApp,
  buildPagamentoFalso,
  config,
  createFacilitadorFalso,
  decodeCabecalho,
  requestPago,
} from './apoio.js';

interface Cobranca {
  x402Version: number;
  resource: { url: string; description: string; mimeType: string };
  accepts: Record<string, unknown>[];
  extensions: {
    bazaar: {
      info: { input: { method: string; queryParams: Record<string, string> } };
      schema: { properties: { input: { properties: { queryParams: Record<string, unknown> } } } };
    };
  };
}

const sabado = new Date('2026-12-12T15:00:00Z');

const pedidosValidos = {
  agenda: '/agenda/cotacoes?data=2026-12-12',
  bilheteria: '/bilheteria/cotacoes?tipo=barco&pessoas=4',
  mobilidade: '/mobilidade/tempo-de-trajeto?origem=museu-historico&destino=barco-baia&saida=14:00',
} as const;

const casos = Object.values(OFERTAS).map((oferta) => [oferta, pedidosValidos[oferta.id]] as const);

async function getCobranca(caminho: string) {
  const { app, facilitador } = buildApp(sabado);
  const resposta = await app.request(caminho);
  return {
    resposta,
    facilitador,
    get cobranca() {
      return decodeCabecalho(resposta.headers.get('PAYMENT-REQUIRED')) as Cobranca;
    },
  };
}

describe('proteção x402', () => {
  it.each(casos)('cobra $id com a oferta do catálogo', async (oferta, caminho) => {
    const { resposta, facilitador, cobranca } = await getCobranca(caminho);
    expect(resposta.status).toBe(402);
    expect(cobranca.x402Version).toBe(2);
    expect(cobranca.accepts).toEqual([
      {
        scheme: 'exact',
        network: 'eip155:84532',
        amount: String(oferta.precoUnidades),
        asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
        payTo: config.payTo,
        maxTimeoutSeconds: expect.any(Number) as number,
        extra: { name: 'USDC', version: '2' },
      },
    ]);
    expect(cobranca.resource).toMatchObject({
      description: oferta.descricao,
      mimeType: 'application/json',
    });
    expect(facilitador.verificacoes).toBe(0);
  });

  it.each(casos)(
    'declara na extensão de descoberta de $id o mesmo schema do catálogo',
    async (oferta, caminho) => {
      const { cobranca } = await getCobranca(caminho);
      const { bazaar } = cobranca.extensions;
      expect(bazaar.info.input).toMatchObject({
        method: 'GET',
        queryParams: oferta.exemploDeEntrada,
      });
      expect(bazaar.schema.properties.input.properties.queryParams).toEqual({
        type: 'object',
        ...toJsonSchema(oferta.parametros),
      });
      expect(oferta.parametros.safeParse(oferta.exemploDeEntrada).success).toBe(true);
    },
  );

  it.each([
    '/agenda/cotacoes?data=2099-01-01',
    '/bilheteria/cotacoes?atracao=lua',
    '/mobilidade/tempo-de-trajeto?origem=centro&destino=centro&saida=10:00',
    '/agenda/cotacoes?data=2026-12-12&data=2026-12-13',
  ])('recusa pedido inválido sem cobrar: %s', async (caminho) => {
    const { resposta, facilitador } = await getCobranca(caminho);
    expect([400, 404]).toContain(resposta.status);
    expect(resposta.headers.get('PAYMENT-REQUIRED')).toBeNull();
    expect(facilitador.verificacoes).toBe(0);
    expect(facilitador.liquidacoes).toBe(0);
  });

  it.each(casos)(
    'entrega $id com PAYMENT-RESPONSE depois de pagamento liquidado',
    async (oferta, caminho) => {
      const { app, facilitador, linhas } = buildApp(sabado);
      const resposta = await requestPago(app, caminho);
      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toMatchObject({ fonte: oferta.id, simulado: true });
      expect(decodeCabecalho(resposta.headers.get('PAYMENT-RESPONSE'))).toMatchObject({
        success: true,
        transaction: TRANSACAO,
      });
      expect(facilitador.verificacoes).toBe(1);
      expect(facilitador.liquidacoes).toBe(1);
      const ultima = JSON.parse(linhas.at(-1) ?? '{}') as Record<string, unknown>;
      expect(ultima).toMatchObject({ rota: oferta.rota, status: 200, transacao: TRANSACAO });
    },
  );

  it('não registra assinatura nem payload no log', async () => {
    const { app, linhas } = buildApp(sabado);
    await requestPago(app, pedidosValidos.agenda);
    const log = linhas.join('\n');
    expect(log).not.toMatch(/signature|authorization|payload/i);
    expect(log).not.toContain(ASSINATURA_FALSA.slice(2, 40));
    expect(JSON.parse(linhas[0] ?? '{}')).not.toHaveProperty('transacao');
  });

  it('não entrega o dado quando a verificação falha', async () => {
    const { app, facilitador } = buildApp(sabado);
    facilitador.pagamentoValido = false;
    const resposta = await requestPago(app, pedidosValidos.bilheteria);
    expect(resposta.status).toBe(402);
    expect(JSON.stringify(await resposta.json())).not.toContain('"fonte"');
    expect(facilitador.liquidacoes).toBe(0);
  });

  it('não entrega o dado quando a liquidação falha', async () => {
    const { app, facilitador, linhas } = buildApp(sabado);
    facilitador.liquidacaoAprovada = false;
    const resposta = await requestPago(app, pedidosValidos.bilheteria);
    expect(resposta.status).toBe(402);
    expect(JSON.stringify(await resposta.json())).not.toContain('"fonte"');
    expect(facilitador.liquidacoes).toBe(1);
    expect(JSON.parse(linhas.at(-1) ?? '{}')).not.toHaveProperty('transacao');
  });

  it.each([
    ['responde erro', () => new Response('{}', { status: 500 })],
    [
      'lança exceção',
      () => {
        throw new Error('falha depois da verificação');
      },
    ],
  ])('não liquida quando a rota %s depois da verificação', async (_caso, rota) => {
    const facilitador = createFacilitadorFalso();
    const app = new Hono();
    app.get(
      OFERTAS.agenda.rota,
      buildPagamento(config, facilitador, () => undefined),
      rota,
    );
    app.onError((_erro, c) => c.json({}, 500));
    const primeira = await app.request(pedidosValidos.agenda);
    const resposta = await app.request(pedidosValidos.agenda, {
      headers: {
        'PAYMENT-SIGNATURE': buildPagamentoFalso(
          decodeCabecalho(primeira.headers.get('PAYMENT-REQUIRED')),
        ),
      },
    });
    expect(resposta.status).toBe(500);
    expect(resposta.headers.get('PAYMENT-RESPONSE')).toBeNull();
    expect(facilitador.verificacoes).toBe(1);
    expect(facilitador.liquidacoes).toBe(0);
  });

  it('não liquida quando a rota do app real falha depois da verificação', async () => {
    const facilitador = createFacilitadorFalso();
    let chamadas = 0;
    const app = createApp({
      config,
      facilitador,
      escreverLog: () => undefined,
      agora: () => {
        chamadas += 1;
        throw new Error('relógio quebrado');
      },
    });
    const resposta = await requestPago(app, pedidosValidos.bilheteria);
    expect(resposta.status).toBe(500);
    expect(await resposta.json()).toEqual({
      erro: { codigo: 'erro_interno', mensagem: 'Erro interno do seller.' },
    });
    expect(resposta.headers.get('PAYMENT-RESPONSE')).toBeNull();
    expect(chamadas).toBe(1);
    expect(facilitador.verificacoes).toBe(1);
    expect(facilitador.liquidacoes).toBe(0);
  });

  it('responde 503 estável sem cobrar quando o facilitador está fora do ar', async () => {
    const facilitador = createFacilitadorFalso();
    facilitador.indisponivel = true;
    const linhas: string[] = [];
    const app = createApp({ config, facilitador, escreverLog: (linha) => linhas.push(linha) });
    const resposta = await app.request(pedidosValidos.mobilidade);
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toEqual({
      erro: {
        codigo: 'facilitador_indisponivel',
        mensagem: 'O facilitador de pagamentos está indisponível. Nada foi cobrado; tente de novo.',
      },
    });
    expect(facilitador.verificacoes).toBe(0);
    expect(linhas.some((linha) => linha.includes('"falha":"facilitador"'))).toBe(true);
    expect((await app.request('/catalogo')).status).toBe(200);
  });

  it.each(['/catalogo', '/saude'])('não cobra %s', async (caminho) => {
    const { resposta, facilitador } = await getCobranca(caminho);
    expect(resposta.status).toBe(200);
    expect(facilitador.verificacoes).toBe(0);
  });
});

describe('createFacilitador', () => {
  it('usa a URL configurada e timeout abaixo do limite do API Gateway', () => {
    const facilitador = createFacilitador(config) as unknown as { url: string; timeoutMs: number };
    expect(facilitador.url).toBe('https://x402.org/facilitator');
    expect(facilitador.timeoutMs).toBe(15_000);
  });
});
