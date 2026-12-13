import type { FacilitatorClient } from '@x402/core/server';
import type { Hono } from 'hono';
import { createApp } from '../src/app.js';

export const config = {
  payTo: '0x1111111111111111111111111111111111111111' as const,
  facilitatorUrl: 'https://x402.org/facilitator',
  porta: 3000,
};

export const TRANSACAO = `0x${'ab'.repeat(32)}`;
export const ASSINATURA_FALSA = `0x${'5a'.repeat(65)}`;

export interface FacilitadorFalso extends FacilitatorClient {
  verificacoes: number;
  liquidacoes: number;
  pagamentoValido: boolean;
  liquidacaoAprovada: boolean;
  indisponivel: boolean;
}

export function createFacilitadorFalso(): FacilitadorFalso {
  const facilitador: FacilitadorFalso = {
    verificacoes: 0,
    liquidacoes: 0,
    pagamentoValido: true,
    liquidacaoAprovada: true,
    indisponivel: false,
    getSupported() {
      if (facilitador.indisponivel) {
        return Promise.reject(new Error('ECONNREFUSED 127.0.0.1:9 detalhe interno'));
      }
      return Promise.resolve({
        kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:84532' }],
        extensions: [],
        signers: {},
      });
    },
    verify() {
      facilitador.verificacoes += 1;
      return Promise.resolve(
        facilitador.pagamentoValido
          ? { isValid: true, payer: '0x2222222222222222222222222222222222222222' }
          : { isValid: false, invalidReason: 'invalid_signature' },
      );
    },
    settle() {
      facilitador.liquidacoes += 1;
      return Promise.resolve(
        facilitador.liquidacaoAprovada
          ? { success: true, transaction: TRANSACAO, network: 'eip155:84532' as const }
          : {
              success: false,
              errorReason: 'insufficient_funds',
              transaction: '',
              network: 'eip155:84532' as const,
            },
      );
    },
  };
  return facilitador;
}

export function buildApp(agora?: Date) {
  const linhas: string[] = [];
  const facilitador = createFacilitadorFalso();
  const app = createApp({
    config,
    facilitador,
    escreverLog: (linha) => linhas.push(linha),
    ...(agora === undefined ? {} : { agora: () => agora }),
  });
  return { app, linhas, facilitador };
}

export function decodeCabecalho(valor: string | null): unknown {
  return JSON.parse(Buffer.from(valor ?? '', 'base64').toString('utf8'));
}

export function buildPagamentoFalso(cobranca: unknown): string {
  const { resource, accepts } = cobranca as { resource: unknown; accepts: unknown[] };
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      resource,
      accepted: accepts[0],
      payload: { signature: ASSINATURA_FALSA, authorization: {} },
    }),
  ).toString('base64');
}

export async function requestPago(app: Hono, caminho: string): Promise<Response> {
  const primeira = await app.request(caminho);
  if (primeira.status !== 402) {
    return primeira;
  }
  const cobranca = decodeCabecalho(primeira.headers.get('PAYMENT-REQUIRED'));
  const paga = await app.request(caminho, {
    headers: { 'PAYMENT-SIGNATURE': buildPagamentoFalso(cobranca) },
  });
  if (paga.status >= 400 && paga.status < 500 && paga.status !== 402) {
    throw new Error(`Erro ${String(paga.status)} depois do pagamento em ${caminho}`);
  }
  return paga;
}
