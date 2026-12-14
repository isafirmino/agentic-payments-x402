import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import { ROTAS_PAGAS } from '../src/precos.js';
import { createServico } from '../src/servico.js';
import type { OpcoesDoServico, ResultadoAcesso } from '../src/servico.js';
import { KEY_ARN, createKmsAssinaturaFalso, createOrcamentoFalso } from './apoio.js';
import type { KmsAssinaturaFalso, OrcamentoFalso } from './apoio.js';

export const SELLER = 'http://localhost:3000';
export const PAY_TO = '0x52908400098527886E0F7030069857D2E4169EE7';
export const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
export const HASH_DO_SELLER = `0x${'ab'.repeat(32)}`;
export const HASH_DA_REDE = `0x${'cd'.repeat(32)}` as const;
export const PORTA = 3001;
export const HOST = `127.0.0.1:${String(PORTA)}`;

export type ModoDoSeller =
  | { tipo: 'liquida'; dado: unknown }
  | { tipo: 'recusa_consulta'; status: number; corpo: string }
  | { tipo: 'falha_apos_pagar'; status: number; corpo: string }
  | { tipo: 'oferta_errada' };

export interface SellerFalso {
  modo: ModoDoSeller;
  pedidos: URL[];
  fetch: typeof globalThis.fetch;
}

function getPreco(url: URL): bigint {
  const rota = Object.values(ROTAS_PAGAS).find((item) => item.caminho === url.pathname);
  return rota?.valor ?? 0n;
}

export function createSellerFalso(orcamento: OrcamentoFalso, modo: ModoDoSeller): SellerFalso {
  const seller: SellerFalso = {
    modo,
    pedidos: [],
    fetch: (entrada, init) => {
      const pedido = new Request(entrada, init);
      const url = new URL(pedido.url);
      seller.pedidos.push(url);
      const atual = seller.modo;
      if (atual.tipo === 'recusa_consulta') {
        return Promise.resolve(
          new Response(atual.corpo, {
            status: atual.status,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }
      const pagamento = pedido.headers.get('PAYMENT-SIGNATURE');
      if (pagamento === null) {
        const preco = getPreco(url) + (atual.tipo === 'oferta_errada' ? 1n : 0n);
        return Promise.resolve(
          new Response('{}', {
            status: 402,
            headers: {
              'PAYMENT-REQUIRED': encodePaymentRequiredHeader({
                x402Version: 2,
                resource: {
                  url: url.href,
                  description: url.pathname,
                  mimeType: 'application/json',
                },
                accepts: [
                  {
                    scheme: 'exact',
                    network: 'eip155:84532',
                    asset: USDC,
                    amount: String(preco),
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
      if (atual.tipo === 'falha_apos_pagar') {
        return Promise.resolve(new Response(atual.corpo, { status: atual.status }));
      }
      return Promise.resolve(
        new Response(JSON.stringify(atual.tipo === 'liquida' ? atual.dado : {}), {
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
    },
  };
  return seller;
}

export interface CenarioDoServico {
  orcamento: OrcamentoFalso;
  kms: KmsAssinaturaFalso;
  seller: SellerFalso;
  eventos: unknown[];
  servico: (pedido: Request) => Promise<Response>;
}

export function opcoesDoCenario(cenario: CenarioDoServico): OpcoesDoServico {
  return {
    porta: PORTA,
    sellerUrl: SELLER,
    payTo: PAY_TO,
    carteira: { endereco: cenario.kms.endereco, keyId: KEY_ARN },
    consulta: cenario.orcamento.consulta,
    getAcesso: () =>
      Promise.resolve({ ok: true, acesso: { kms: cenario.kms, dynamo: cenario.orcamento.dynamo } }),
    fetch: cenario.seller.fetch,
  };
}

export function createCenario(
  teto = 50_000,
  modo: ModoDoSeller = { tipo: 'liquida', dado: { fonte: 'bilheteria' } },
  extra: Partial<OpcoesDoServico> & { acesso?: ResultadoAcesso } = {},
): CenarioDoServico {
  const orcamento = createOrcamentoFalso(teto);
  const kms = createKmsAssinaturaFalso();
  const seller = createSellerFalso(orcamento, modo);
  const eventos: unknown[] = [];
  const { acesso, ...opcoes } = extra;
  const servico = createServico({
    porta: PORTA,
    sellerUrl: SELLER,
    payTo: PAY_TO,
    carteira: { endereco: kms.endereco, keyId: KEY_ARN },
    consulta: orcamento.consulta,
    getAcesso: () =>
      Promise.resolve(acesso ?? { ok: true, acesso: { kms, dynamo: orcamento.dynamo } }),
    fetch: seller.fetch,
    aoRegistrar: (evento) => eventos.push(evento),
    ...opcoes,
  });
  return { orcamento, kms, seller, eventos, servico };
}

export function buildPedido(
  metodo: string,
  caminho: string,
  corpo?: unknown,
  cabecalhos: Record<string, string> = {},
): Request {
  return new Request(`http://${HOST}${caminho}`, {
    method: metodo,
    headers: {
      host: HOST,
      ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...cabecalhos,
    },
    ...(corpo === undefined
      ? {}
      : { body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) }),
  });
}
