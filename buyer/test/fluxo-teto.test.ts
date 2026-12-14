import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import { describe, expect, it } from 'vitest';
import { createClientePagador } from '../src/cliente.js';
import type { CompraConcluida } from '../src/cliente.js';
import { buildUrlDaBilheteria, buildUrlDaMobilidade } from '../src/consultas.js';
import { ROTAS_PAGAS } from '../src/precos.js';
import { OrcamentoRecusadoError } from '../src/reserva.js';
import { parseTeto } from '../src/teto.js';
import { KEY_ARN, createKmsAssinaturaFalso, createOrcamentoFalso } from './apoio.js';
import type { OrcamentoFalso } from './apoio.js';

const SELLER = 'http://localhost:3000';
const PAY_TO = '0x52908400098527886E0F7030069857D2E4169EE7';
const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const HASH_DO_SELLER = `0x${'ab'.repeat(32)}`;
const HASH_DA_REDE = `0x${'cd'.repeat(32)}` as const;

function getPreco(url: URL): bigint {
  const rota = Object.values(ROTAS_PAGAS).find((item) => item.caminho === url.pathname);
  if (rota === undefined) {
    throw new Error(`rota desconhecida: ${url.pathname}`);
  }
  return rota.valor;
}

function createSellerQueLiquida(orcamento: OrcamentoFalso): typeof globalThis.fetch {
  return (entrada, init) => {
    const pedido = new Request(entrada, init);
    const url = new URL(pedido.url);
    const pagamento = pedido.headers.get('PAYMENT-SIGNATURE');
    if (pagamento === null) {
      return Promise.resolve(
        new Response('{}', {
          status: 402,
          headers: {
            'PAYMENT-REQUIRED': encodePaymentRequiredHeader({
              x402Version: 2,
              resource: { url: url.href, description: url.pathname, mimeType: 'application/json' },
              accepts: [
                {
                  scheme: 'exact',
                  network: 'eip155:84532',
                  asset: USDC,
                  amount: String(getPreco(url)),
                  payTo: PAY_TO,
                  maxTimeoutSeconds: 300,
                  extra: { name: 'USDC', version: '2' },
                },
              ],
            }),
          },
        }),
      );
    }
    const { payload } = decodePaymentSignatureHeader(pagamento);
    const { authorization } = payload as { authorization: { from: string; nonce: string } };
    orcamento.blockchain.usadas.set(authorization.nonce, HASH_DA_REDE);
    return Promise.resolve(
      new Response('{"dado":true}', {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'PAYMENT-RESPONSE': encodePaymentResponseHeader({
            success: true,
            transaction: HASH_DO_SELLER,
            network: 'eip155:84532',
            payer: authorization.from,
          }),
        },
      }),
    );
  };
}

function setup(teto: string) {
  const unidades = parseTeto(teto);
  if (!unidades.ok) {
    throw new Error(unidades.erro);
  }
  const orcamento = createOrcamentoFalso(Number(unidades.unidades));
  const kms = createKmsAssinaturaFalso();
  const compras: CompraConcluida[] = [];
  const fetchPagador = createClientePagador({
    kms,
    carteira: { endereco: kms.endereco, keyId: KEY_ARN },
    payTo: PAY_TO,
    sellerUrl: SELLER,
    orcamento,
    fetch: createSellerQueLiquida(orcamento),
    aoConcluirCompra: (compra) => compras.push(compra),
  });
  return { orcamento, kms, fetchPagador, compras };
}

async function getRecusa(promessa: Promise<unknown>): Promise<OrcamentoRecusadoError> {
  const erro: unknown = await promessa.catch((e: unknown) => e);
  expect(erro).toBeInstanceOf(OrcamentoRecusadoError);
  return erro as OrcamentoRecusadoError;
}

describe('fluxo completo do teto, simulado', () => {
  it('com teto 0 recusa a compra sem chamar o KMS', async () => {
    const { kms, fetchPagador, orcamento } = setup('0');
    const recusa = await getRecusa(fetchPagador(buildUrlDaBilheteria(SELLER)));
    expect(recusa.motivo).toBe('compras_desativadas');
    expect(kms.pedidos).toHaveLength(0);
    expect(orcamento.listReservas()).toEqual([]);
  });

  it('com teto 0,03 compra a bilheteria, confirma pela blockchain e bloqueia a mobilidade antes de assinar', async () => {
    const { kms, fetchPagador, orcamento, compras } = setup('0,03');
    expect((await fetchPagador(buildUrlDaBilheteria(SELLER))).status).toBe(200);
    expect(kms.pedidos).toHaveLength(1);
    expect(compras).toEqual([
      expect.objectContaining({ rota: 'bilheteria', estado: 'confirmada', hash: HASH_DA_REDE }),
    ]);
    const recusa = await getRecusa(fetchPagador(buildUrlDaMobilidade(SELLER)));
    expect(recusa.motivo).toBe('saldo_insuficiente');
    expect(kms.pedidos).toHaveLength(1);
    expect(orcamento.getTarefa()).toMatchObject({
      teto: 30_000,
      disponivel: 0,
      reservado: 0,
      gastoConfirmado: 30_000,
    });
    expect(orcamento.listReservas()).toEqual([
      expect.objectContaining({ rota: 'bilheteria', estado: 'confirmada', hash: HASH_DA_REDE }),
    ]);
  });

  it('com teto 0,05 deixa passar só duas de cinco compras simultâneas de 0,02', async () => {
    const { kms, fetchPagador, orcamento } = setup('0.05');
    const resultados = await Promise.allSettled(
      Array.from({ length: 5 }, () => fetchPagador(buildUrlDaMobilidade(SELLER))),
    );
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    for (const resultado of resultados.filter((r) => r.status === 'rejected')) {
      expect((resultado.reason as OrcamentoRecusadoError).motivo).toBe('saldo_insuficiente');
    }
    expect(kms.pedidos).toHaveLength(2);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 10_000, gastoConfirmado: 40_000 });
  });

  it('nenhuma expressão de escrita da compra cita o teto, e a compra não usa Put', async () => {
    const { fetchPagador, orcamento } = setup('0,03');
    await fetchPagador(buildUrlDaBilheteria(SELLER));
    await fetchPagador(buildUrlDaMobilidade(SELLER)).catch(() => undefined);
    const tipos = new Set(orcamento.comandos.map((comando) => comando.tipo));
    expect(tipos).toEqual(new Set(['Get', 'Query', 'Update', 'TransactWrite']));
    interface Atualizacao {
      UpdateExpression: string;
      ExpressionAttributeNames?: Record<string, string>;
    }
    const atualizacoes = orcamento.comandos.flatMap((comando) => {
      const entrada = comando.entrada as Partial<Atualizacao> & {
        TransactItems?: { Update: Atualizacao }[];
      };
      return [
        ...(entrada.UpdateExpression === undefined ? [] : [entrada as Atualizacao]),
        ...(entrada.TransactItems ?? []).map((item) => item.Update),
      ];
    });
    expect(atualizacoes.length).toBeGreaterThan(0);
    for (const { UpdateExpression, ExpressionAttributeNames } of atualizacoes) {
      expect(UpdateExpression).not.toMatch(/\bteto\b/);
      expect(Object.values(ExpressionAttributeNames ?? {})).not.toContain('teto');
    }
    expect(orcamento.getTarefa()).toMatchObject({ teto: 30_000 });
  });
});
