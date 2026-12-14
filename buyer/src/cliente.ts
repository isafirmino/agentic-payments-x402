import { x402Client } from '@x402/core/client';
import type { BeforePaymentCreationHook } from '@x402/core/client';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import type { Carteira } from './kms.js';
import { createSignerKms } from './signer.js';
import type { ClienteKmsAssinatura } from './signer.js';
import { getPrecoDaRota } from './precos.js';
import { OfertaRecusadaError, REDE, createValidacaoAntesDeAssinar } from './validate-oferta.js';

export interface OpcoesDoClientePagador {
  kms: ClienteKmsAssinatura;
  carteira: Carteira;
  payTo: `0x${string}`;
  sellerUrl: string;
  fetch?: typeof globalThis.fetch;
  agora?: () => number;
}

export type FetchPagador = (entrada: string | URL, init?: RequestInit) => Promise<Response>;

interface Tentativa {
  falha: Error | undefined;
}

export function createFetchSemRedirecionar(base: typeof globalThis.fetch): typeof globalThis.fetch {
  return (entrada, init) => base(new Request(entrada, { ...init, redirect: 'error' }));
}

function capturarFalha(
  gancho: BeforePaymentCreationHook,
  tentativa: Tentativa,
): BeforePaymentCreationHook {
  return async (contexto) => {
    try {
      return await gancho(contexto);
    } catch (erro) {
      tentativa.falha = erro instanceof Error ? erro : tentativa.falha;
      throw erro;
    }
  };
}

export function createClientePagador(opcoes: OpcoesDoClientePagador): FetchPagador {
  const { kms, carteira, payTo, sellerUrl, agora } = opcoes;
  const fetchBase = createFetchSemRedirecionar(opcoes.fetch ?? globalThis.fetch);

  return async (entrada, init) => {
    const preco = getPrecoDaRota(entrada, sellerUrl);
    if (preco === undefined) {
      throw new OfertaRecusadaError({
        motivo: 'rota',
        mensagem:
          'Rota recusada; o buyer só compra agenda, bilheteria e mobilidade, no seller configurado.',
      });
    }
    const { valor } = preco;
    const signer = createSignerKms({
      kms,
      keyId: carteira.keyId,
      endereco: carteira.endereco,
      payTo,
      valor,
      ...(agora === undefined ? {} : { agora }),
    });
    const ganchosAntesDeAssinar = [createValidacaoAntesDeAssinar({ payTo, valor })];
    const tentativa: Tentativa = { falha: undefined };
    const x402 = new x402Client().register(REDE, new ExactEvmScheme(signer));
    for (const gancho of ganchosAntesDeAssinar) {
      x402.onBeforePaymentCreation(capturarFalha(gancho, tentativa));
    }
    x402.onPaymentCreationFailure(({ error }) => {
      tentativa.falha = error;
      return Promise.resolve(undefined);
    });
    try {
      return await wrapFetchWithPayment(fetchBase, x402)(entrada, init);
    } catch (erro) {
      throw tentativa.falha ?? erro;
    }
  };
}
