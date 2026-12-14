import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  MENSAGEM_DA_CONSULTA_RECUSADA,
  createServico,
  createServidor,
  parsePorta,
} from '../src/servico.js';
import { TAREFA_FALSA, createErroAws } from './apoio.js';
import { PORTA, buildPedido, createCenario, opcoesDoCenario } from './servico-apoio.js';

interface Exemplo {
  nome: string;
  pedido: { metodo: string; caminho: string; corpo?: unknown };
  resposta: { status: number; corpo: Record<string, unknown> };
}

interface Contrato {
  tarefaId: string;
  camposVariaveis: string[];
  exemplos: Exemplo[];
}

const contrato = JSON.parse(
  readFileSync(new URL('../../contrato/compras.json', import.meta.url), 'utf8'),
) as Contrato;
const COMPRAS = `/tarefas/${TAREFA_FALSA}/compras`;
const PEDIDO_DA_AGENDA = { rota: 'agenda', consulta: { data: '2026-12-21' } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function normalizeVariaveis(valor: unknown, esperado: unknown): unknown {
  if (Array.isArray(valor) && Array.isArray(esperado)) {
    return valor.map((item, indice) => normalizeVariaveis(item, esperado[indice]));
  }
  if (
    typeof valor !== 'object' ||
    valor === null ||
    typeof esperado !== 'object' ||
    esperado === null
  ) {
    return valor;
  }
  const modelo = esperado as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(valor).map(([chave, item]) =>
      contrato.camposVariaveis.includes(chave) && typeof item === 'string'
        ? [chave, modelo[chave]]
        : [chave, normalizeVariaveis(item, modelo[chave])],
    ),
  );
}

async function readCorpo(resposta: Response): Promise<Record<string, unknown>> {
  return (await resposta.json()) as Record<string, unknown>;
}

describe('contrato entre agente e buyer', () => {
  it('produz exatamente as respostas dos exemplos, na ordem', async () => {
    const [primeiro] = contrato.exemplos;
    const cenario = createCenario(50_000, { tipo: 'liquida', dado: primeiro?.resposta.corpo.dado });
    expect(contrato.tarefaId).toBe(TAREFA_FALSA);
    for (const exemplo of contrato.exemplos) {
      if (exemplo.nome === 'consulta_recusada') {
        const { mensagemDoSeller: mensagem } = exemplo.resposta.corpo.erro as {
          mensagemDoSeller: string;
        };
        cenario.seller.modo = {
          tipo: 'recusa_consulta',
          status: 400,
          corpo: JSON.stringify({ erro: { codigo: 'parametros_invalidos', mensagem } }),
        };
      }
      if (exemplo.nome === 'falha_apos_pagamento') {
        cenario.seller.modo = { tipo: 'falha_apos_pagar', status: 500, corpo: 'erro interno' };
      }
      if (exemplo.nome === 'oferta_recusada') {
        cenario.seller.modo = { tipo: 'oferta_errada' };
      }
      const resposta = await cenario.servico(
        buildPedido(exemplo.pedido.metodo, exemplo.pedido.caminho, exemplo.pedido.corpo),
      );
      const corpo = await readCorpo(resposta);
      expect({ nome: exemplo.nome, status: resposta.status }).toEqual({
        nome: exemplo.nome,
        status: exemplo.resposta.status,
      });
      expect(normalizeVariaveis(corpo, exemplo.resposta.corpo)).toEqual(exemplo.resposta.corpo);
      if (typeof corpo.reservaId === 'string') {
        expect(corpo.reservaId).toMatch(UUID);
      }
    }
  });
});

describe('proteções do serviço local', () => {
  it.each([
    ['sec-fetch-site', 'cross-site'],
    ['sec-fetch-site', 'same-origin'],
  ])('recusa pedido de navegador com %s, mesmo sem Origin', async (nome, valor) => {
    const { servico, orcamento } = createCenario();
    const resposta = await servico(
      buildPedido('GET', `/tarefas/${TAREFA_FALSA}`, undefined, { [nome]: valor }),
    );
    expect(resposta.status).toBe(403);
    expect(orcamento.comandos).toEqual([]);
  });

  it('recusa pedidos de navegador, com Origin, sem chamar o seller', async () => {
    const { servico, seller } = createCenario();
    const resposta = await servico(
      buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA, { origin: 'https://site.exemplo' }),
    );
    expect(resposta.status).toBe(403);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'pedido_invalido', motivo: 'origem' },
    });
    expect(seller.pedidos).toHaveLength(0);
  });

  it.each(['evil.exemplo:3001', '127.0.0.1:9999', '127.0.0.1', ''])(
    'recusa o Host %j, contra DNS rebinding',
    async (host) => {
      const { servico } = createCenario();
      const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA, { host }));
      expect(resposta.status).toBe(403);
      expect(await readCorpo(resposta)).toMatchObject({ erro: { motivo: 'host' } });
    },
  );

  it('aceita localhost na porta do serviço', async () => {
    const { servico } = createCenario();
    const resposta = await servico(
      buildPedido('GET', `/tarefas/${TAREFA_FALSA}`, undefined, {
        host: `localhost:${String(PORTA)}`,
      }),
    );
    expect(resposta.status).toBe(200);
  });

  it('exige Content-Type application/json, o que força o preflight do navegador', async () => {
    const { servico, seller } = createCenario();
    const resposta = await servico(
      buildPedido('POST', COMPRAS, JSON.stringify(PEDIDO_DA_AGENDA), {
        'content-type': 'text/plain',
      }),
    );
    expect(resposta.status).toBe(415);
    expect(seller.pedidos).toHaveLength(0);
  });

  it('aceita application/json com charset', async () => {
    const { servico } = createCenario();
    const resposta = await servico(
      buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA, {
        'content-type': 'Application/JSON; charset=utf-8',
      }),
    );
    expect(resposta.status).toBe(200);
  });

  it('recusa corpo acima de 8 KB', async () => {
    const { servico } = createCenario();
    const resposta = await servico(
      buildPedido('POST', COMPRAS, { rota: 'agenda', consulta: { data: 'x'.repeat(9000) } }),
    );
    expect(resposta.status).toBe(413);
  });

  it.each([
    ['JSON inválido', '{rota', 'json'],
    ['rota fora da tabela', { rota: 'ingressos', consulta: {} }, 'esquema'],
    ['campo a mais', { ...PEDIDO_DA_AGENDA, url: 'https://outro.exemplo' }, 'esquema'],
    ['consulta com objeto', { rota: 'agenda', consulta: { data: { $ne: 1 } } }, 'esquema'],
    ['nome de parâmetro estranho', { rota: 'agenda', consulta: { __proto__x: '1' } }, 'esquema'],
    ['valor longo', { rota: 'agenda', consulta: { data: 'x'.repeat(65) } }, 'esquema'],
    [
      'parâmetros demais',
      {
        rota: 'agenda',
        consulta: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${String(i)}`, '1'])),
      },
      'esquema',
    ],
  ])('recusa %s antes de qualquer compra', async (_caso, corpo, motivo) => {
    const { servico, seller, kms } = createCenario();
    const resposta = await servico(buildPedido('POST', COMPRAS, corpo));
    expect(resposta.status).toBe(400);
    expect(await readCorpo(resposta)).toMatchObject({ erro: { tipo: 'pedido_invalido', motivo } });
    expect(seller.pedidos).toHaveLength(0);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('recusa id de tarefa que não é UUID', async () => {
    const { servico } = createCenario();
    const resposta = await servico(buildPedido('POST', '/tarefas/abc/compras', PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(400);
    expect(await readCorpo(resposta)).toMatchObject({ erro: { motivo: 'tarefa' } });
  });

  it.each([
    ['POST', `/tarefas/${TAREFA_FALSA}`, 'GET'],
    ['GET', COMPRAS, 'POST'],
    ['PUT', COMPRAS, 'POST'],
  ])('responde 405 para %s em %s', async (metodo, caminho, permitido) => {
    const { servico } = createCenario();
    const resposta = await servico(buildPedido(metodo, caminho));
    expect(resposta.status).toBe(405);
    expect(resposta.headers.get('allow')).toBe(permitido);
  });

  it.each(['/', '/tarefas', '/tarefas/x/teto', `/tarefas/${TAREFA_FALSA}/compras/1`])(
    'responde 404 fora do contrato: %s',
    async (caminho) => {
      const { servico } = createCenario();
      expect((await servico(buildPedido('POST', caminho, {}))).status).toBe(404);
    },
  );
});

describe('compra pelo serviço', () => {
  it('monta a URL a partir da rota e da consulta, no seller configurado', async () => {
    const { servico, seller } = createCenario(50_000, { tipo: 'liquida', dado: { ok: true } });
    await servico(
      buildPedido('POST', COMPRAS, {
        rota: 'mobilidade',
        consulta: { origem: 'museu-historico', destino: 'barco-baia', saida: '14:00' },
      }),
    );
    expect(seller.pedidos[0]?.href).toBe(
      'http://localhost:3000/mobilidade/tempo-de-trajeto?origem=museu-historico&destino=barco-baia&saida=14%3A00',
    );
  });

  it('com teto 0 recusa sem pedir assinatura', async () => {
    const { servico, kms } = createCenario(0);
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(409);
    expect(await readCorpo(resposta)).toEqual({
      erro: {
        tipo: 'orcamento',
        motivo: 'compras_desativadas',
        mensagem: 'Compras desativadas nesta tarefa: o teto é zero.',
      },
      saldoDisponivel: '0',
    });
    expect(kms.pedidos).toHaveLength(0);
  });

  it('recusa oferta diferente do preço da rota, sem assinar', async () => {
    const { servico, kms } = createCenario(50_000, { tipo: 'oferta_errada' });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'oferta_recusada', motivo: 'valor' },
    });
    expect(kms.pedidos).toHaveLength(0);
  });

  it('informa a compra quando o seller falha depois do pagamento', async () => {
    const { servico } = createCenario(50_000, {
      tipo: 'falha_apos_pagar',
      status: 500,
      corpo: 'erro',
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'fornecedor', motivo: 'sem_dado' },
      compra: { estado: 'incerta', valor: '10000' },
      saldoDisponivel: '40000',
    });
  });

  it('informa a compra quando o seller devolve 200 sem JSON', async () => {
    const cenario = createCenario(50_000, { tipo: 'liquida', dado: undefined });
    const resposta = await cenario.servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'fornecedor', motivo: 'sem_dado' },
      compra: { estado: 'confirmada' },
    });
  });

  it('recusa dado acima de 64 KB', async () => {
    const { servico } = createCenario(50_000, {
      tipo: 'liquida',
      dado: { texto: 'x'.repeat(70_000) },
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
  });

  it.each([
    [400, '{"erro":{"codigo":"x","mensagem":"linha\\u0007 com controle"}}', 'linha� com controle'],
    [422, '{"outro":"formato"}', undefined],
    [400, 'não é json', undefined],
    [400, JSON.stringify({ erro: { codigo: 'x', mensagem: 'y'.repeat(500) } }), 'y'.repeat(200)],
  ])(
    'repassa a recusa %i do seller como consulta_recusada, com o texto dele à parte',
    async (status, corpo, mensagemDoSeller) => {
      const { servico, kms } = createCenario(50_000, { tipo: 'recusa_consulta', status, corpo });
      const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
      expect(resposta.status).toBe(422);
      expect(await readCorpo(resposta)).toEqual({
        erro: {
          tipo: 'consulta_recusada',
          motivo: 'parametros',
          mensagem: MENSAGEM_DA_CONSULTA_RECUSADA,
          ...(mensagemDoSeller === undefined ? {} : { mensagemDoSeller }),
        },
      });
      expect(kms.pedidos).toHaveLength(0);
    },
  );

  it('não perde a compra paga quando o corpo do seller quebra no meio', async () => {
    const cenario = createCenario();
    const base = cenario.seller.fetch;
    const servico = createServico({
      ...opcoesDoCenario(cenario),
      fetch: async (entrada, init) => {
        const resposta = await base(entrada, init);
        if (resposta.status !== 200) {
          return resposta;
        }
        const corpo = new ReadableStream({
          start(controle) {
            controle.error(new Error('conexão cortada'));
          },
        });
        return new Response(corpo, { status: 200, headers: resposta.headers });
      },
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'fornecedor', motivo: 'sem_dado' },
      compra: { estado: 'confirmada', valor: '10000' },
      saldoDisponivel: '40000',
    });
  });

  it('não perde a compra paga quando o corpo do seller passa de 1 MiB', async () => {
    const { servico } = createCenario(50_000, {
      tipo: 'liquida',
      dado: { texto: 'x'.repeat(1_100_000) },
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({ compra: { estado: 'confirmada' } });
  });

  it('desiste do seller que não responde a tempo e deixa a reserva para a conferência', async () => {
    const cenario = createCenario();
    const base = cenario.seller.fetch;
    const servico = createServico({
      ...opcoesDoCenario(cenario),
      tempoMaximoDaCompraMs: 1_000,
      fetch: async (entrada, init) => {
        const pedido = new Request(entrada, init);
        if (pedido.headers.get('PAYMENT-SIGNATURE') === null) {
          return base(entrada, init);
        }
        await base(entrada, init);
        return new Promise<Response>((_resolve, rejeitar) => {
          if (pedido.signal.aborted) {
            rejeitar(pedido.signal.reason as Error);
            return;
          }
          pedido.signal.addEventListener('abort', () => {
            rejeitar(pedido.signal.reason as Error);
          });
        });
      },
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'fornecedor', motivo: 'falha' },
      compra: { valor: '10000' },
    });
  });

  it('trata falha do KMS como indisponível, não como falha do seller', async () => {
    const cenario = createCenario();
    cenario.kms.falha = createErroAws('AccessDeniedException');
    const resposta = await cenario.servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(503);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'indisponivel', motivo: 'carteira' },
    });
    expect(cenario.orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
  });

  it('trata a recusa da segunda barreira, no signer, como oferta recusada', async () => {
    const cenario = createCenario();
    const servico = createServico({ ...opcoesDoCenario(cenario), agora: () => 0 });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'oferta_recusada', motivo: 'prazo' },
    });
    expect(cenario.kms.pedidos).toHaveLength(0);
  });

  it('trata outra resposta do seller sem pagamento como falha do fornecedor', async () => {
    const { servico } = createCenario(50_000, {
      tipo: 'recusa_consulta',
      status: 500,
      corpo: '{}',
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'fornecedor', motivo: 'sem_pagamento' },
    });
  });

  it('trata falha de rede do seller como falha do fornecedor', async () => {
    const { servico } = createCenario(50_000, undefined, {
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    const resposta = await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(502);
    expect(await readCorpo(resposta)).toEqual({
      erro: {
        tipo: 'fornecedor',
        motivo: 'falha',
        mensagem: 'A compra falhou antes da liquidação (TypeError).',
      },
    });
  });

  it('responde 503 quando a role de pagamento não está disponível', async () => {
    const { servico, seller } = createCenario(50_000, undefined, {
      acesso: { ok: false, erro: 'A sessão AWS expirou: entre de novo com o SSO.' },
    });
    for (const pedido of [
      buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA),
      buildPedido('GET', `/tarefas/${TAREFA_FALSA}`),
    ]) {
      const resposta = await servico(pedido);
      expect(resposta.status).toBe(503);
      expect(await readCorpo(resposta)).toEqual({
        erro: {
          tipo: 'indisponivel',
          motivo: 'acesso',
          mensagem: 'A sessão AWS expirou: entre de novo com o SSO.',
        },
      });
    }
    expect(seller.pedidos).toHaveLength(0);
  });

  it('responde 503 quando a tabela falha na reserva', async () => {
    const cenario = createCenario();
    cenario.orcamento.falhas.TransactWrite = createErroAws(
      'ProvisionedThroughputExceededException',
    );
    const resposta = await cenario.servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    expect(resposta.status).toBe(503);
    expect(await readCorpo(resposta)).toMatchObject({
      erro: { tipo: 'indisponivel', motivo: 'falha_de_acesso' },
    });
  });

  it('registra cada pedido sem dado de assinatura', async () => {
    const { servico, eventos } = createCenario();
    await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    await servico(buildPedido('POST', COMPRAS, '{', {}));
    await servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`, undefined, { origin: 'x' }));
    await servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`));
    expect(eventos).toEqual([
      {
        evento: 'compra',
        status: 200,
        tarefaId: TAREFA_FALSA,
        rota: 'agenda',
        estado: 'confirmada',
      },
      { evento: 'recusa', status: 400, tarefaId: TAREFA_FALSA, tipo: 'pedido_invalido' },
      { evento: 'recusa', status: 403, tipo: 'pedido_invalido' },
      { evento: 'tarefa', status: 200, tarefaId: TAREFA_FALSA },
    ]);
  });
});

describe('resumo da tarefa', () => {
  it('responde 404 para tarefa inexistente', async () => {
    const { servico } = createCenario();
    const resposta = await servico(
      buildPedido('GET', '/tarefas/0b6f2c8e-1a2b-4c3d-8e4f-5a6b7c8d9e0f'),
    );
    expect(resposta.status).toBe(404);
  });

  it('responde 503 quando a tabela falha', async () => {
    const cenario = createCenario();
    cenario.orcamento.falhas.Get = createErroAws('AccessDeniedException');
    expect((await cenario.servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`))).status).toBe(
      503,
    );
  });

  it('responde 503 quando a listagem das reservas falha', async () => {
    const cenario = createCenario();
    cenario.orcamento.falhas.Query = createErroAws('AccessDeniedException');
    const resposta = await cenario.servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`));
    expect(resposta.status).toBe(503);
  });

  it('não busca hash no resumo: ele fica para o comando de conferência (ADR 0010)', async () => {
    const cenario = createCenario();
    cenario.orcamento.blockchain.falhaDoHash = 'HttpRequestError';
    const compra = await readCorpo(
      await cenario.servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA)),
    );
    expect(compra).toMatchObject({ estado: 'confirmada' });
    expect(compra.hash).toBeUndefined();
    cenario.orcamento.blockchain.falhaDoHash = undefined;
    const pedidosAntes = cenario.orcamento.blockchain.pedidosDeHash.length;
    const corpo = await readCorpo(
      await cenario.servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`)),
    );
    expect(corpo).toMatchObject({ gastoConfirmado: '10000', compras: [{ estado: 'confirmada' }] });
    expect((corpo.compras as Record<string, unknown>[])[0]?.hash).toBeUndefined();
    expect(cenario.orcamento.blockchain.pedidosDeHash).toHaveLength(pedidosAntes);
  });

  it('mantém a compra incerta dentro do prazo da autorização', async () => {
    const cenario = createCenario(50_000, { tipo: 'falha_apos_pagar', status: 500, corpo: 'erro' });
    await cenario.servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    const corpo = await readCorpo(
      await cenario.servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`)),
    );
    expect(corpo).toMatchObject({ reservado: '10000', compras: [{ estado: 'incerta' }] });
  });

  it('confirma pela blockchain a compra incerta depois do prazo', async () => {
    const cenario = createCenario(50_000, { tipo: 'falha_apos_pagar', status: 500, corpo: 'erro' });
    let relogio = Math.floor(Date.now() / 1000);
    const servico = createServico({ ...opcoesDoCenario(cenario), agora: () => relogio });
    await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    relogio += 1_000;
    const corpo = await readCorpo(await servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`)));
    expect(corpo).toMatchObject({
      gastoConfirmado: '10000',
      reservado: '0',
      compras: [{ estado: 'confirmada' }],
      avisos: [],
    });
  });

  it('devolve o que está gravado e avisa quando a RPC falha', async () => {
    const cenario = createCenario(50_000, { tipo: 'falha_apos_pagar', status: 500, corpo: 'erro' });
    let relogio = Math.floor(Date.now() / 1000);
    const servico = createServico({ ...opcoesDoCenario(cenario), agora: () => relogio });
    await servico(buildPedido('POST', COMPRAS, PEDIDO_DA_AGENDA));
    relogio += 1_000;
    cenario.orcamento.blockchain.falhaDoEstado = 'HttpRequestError';
    const corpo = await readCorpo(await servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`)));
    expect(corpo).toMatchObject({ reservado: '10000', compras: [{ estado: 'incerta' }] });
    expect(corpo.avisos).not.toEqual([]);
  });

  it('avisa quando a conferência não consegue listar', async () => {
    const cenario = createCenario();
    let consultas = 0;
    const dynamo = cenario.orcamento.dynamo;
    const servico = createServico({
      ...opcoesDoCenario(cenario),
      getAcesso: () =>
        Promise.resolve({
          ok: true,
          acesso: {
            kms: cenario.kms,
            dynamo: {
              send: ((comando: { constructor: { name: string } }) => {
                if (comando.constructor.name === 'QueryCommand') {
                  consultas += 1;
                  if (consultas === 1) {
                    return Promise.reject(createErroAws('AccessDeniedException'));
                  }
                }
                return (dynamo.send as (c: unknown) => Promise<unknown>)(comando);
              }) as typeof dynamo.send,
            },
          },
        }),
    });
    const corpo = await readCorpo(await servico(buildPedido('GET', `/tarefas/${TAREFA_FALSA}`)));
    expect(corpo.avisos).toEqual([
      expect.stringContaining('Conferência na blockchain não concluída'),
    ]);
  });
});

describe('porta do serviço', () => {
  it.each([
    [undefined, { ok: true, porta: 3001 }],
    ['', { ok: true, porta: 3001 }],
    ['4000', { ok: true, porta: 4000 }],
  ])('aceita %j', (valor, esperado) => {
    expect(parsePorta(valor)).toEqual(esperado);
  });

  it.each(['0', '65536', 'abc', '3001.5', '-1', '123456'])('recusa %j', (valor) => {
    expect(parsePorta(valor)).toEqual({
      ok: false,
      erro: 'BUYER_PORT precisa ser um inteiro entre 1 e 65535.',
    });
  });
});

describe('servidor HTTP', () => {
  async function startServidor() {
    const cenario = createCenario();
    let servico: (pedido: Request) => Promise<Response> = cenario.servico;
    const eventos: unknown[] = [];
    const servidor = createServidor(
      (pedido) => servico(pedido),
      (evento) => eventos.push(evento),
    );
    await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
    const { port } = servidor.address() as AddressInfo;
    servico = createServico({ ...opcoesDoCenario(cenario), porta: port });
    return {
      servidor,
      eventos,
      url: `http://127.0.0.1:${String(port)}`,
      trocar: (novo: typeof servico) => (servico = novo),
    };
  }

  it('atende pelo socket local, com o Host da porta real', async () => {
    const { servidor, url } = await startServidor();
    try {
      const resposta = await fetch(`${url}/tarefas/${TAREFA_FALSA}/compras`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(PEDIDO_DA_AGENDA),
      });
      expect(resposta.status).toBe(200);
      expect(await readCorpo(resposta)).toMatchObject({ estado: 'confirmada', valor: '10000' });
      const resumo = await fetch(`${url}/tarefas/${TAREFA_FALSA}`);
      expect(resumo.status).toBe(200);
    } finally {
      servidor.close();
    }
  });

  it('corta o corpo acima de 8 KB já na leitura', async () => {
    const { servidor, url } = await startServidor();
    try {
      const resposta = await fetch(`${url}/tarefas/${TAREFA_FALSA}/compras`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'x'.repeat(20_000),
      });
      expect(resposta.status).toBe(413);
    } finally {
      servidor.close();
    }
  });

  it('responde 500 genérico quando o serviço lança', async () => {
    const { servidor, url, trocar, eventos } = await startServidor();
    trocar(() => Promise.reject(new RangeError('detalhe interno')));
    try {
      const resposta = await fetch(`${url}/tarefas/${TAREFA_FALSA}`);
      expect(resposta.status).toBe(500);
      expect(await resposta.text()).not.toContain('detalhe interno');
      expect(eventos).toEqual([{ evento: 'falha', status: 500, erro: 'RangeError' }]);
    } finally {
      servidor.close();
    }
  });
});
