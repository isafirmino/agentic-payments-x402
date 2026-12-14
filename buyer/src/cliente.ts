import { x402Client } from '@x402/core/client';
import type { BeforePaymentCreationHook } from '@x402/core/client';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import type { Carteira } from './kms.js';
import { getPrecoDaRota } from './precos.js';
import type { PrecoDaRota } from './precos.js';
import {
  FalhaDoOrcamentoError,
  OrcamentoRecusadoError,
  createReserva,
  isRecusaDoOrcamento,
  registerAutorizacao,
  releaseReserva,
} from './reserva.js';
import type { Reserva } from './reserva.js';
import { createSignerKms } from './signer.js';
import type { Autorizacao, ClienteKmsAssinatura } from './signer.js';
import type { ClienteDynamo } from './tarefa.js';
import { OfertaRecusadaError, REDE, createValidacaoAntesDeAssinar } from './validate-oferta.js';

export interface Orcamento {
  dynamo: ClienteDynamo;
  tarefaId: string;
}

export interface OpcoesDoClientePagador {
  kms: ClienteKmsAssinatura;
  carteira: Carteira;
  payTo: `0x${string}`;
  sellerUrl: string;
  orcamento: Orcamento;
  fetch?: typeof globalThis.fetch;
  agora?: () => number;
  aoFalharLiberacao?: (erro: string) => void;
}

export type FetchPagador = (entrada: string | URL, init?: RequestInit) => Promise<Response>;

interface Tentativa {
  falha: Error | undefined;
  reserva: Reserva | undefined;
  assinada: boolean;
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

function createReservaAntesDeAssinar(
  orcamento: Orcamento,
  preco: PrecoDaRota,
  tentativa: Tentativa,
): BeforePaymentCreationHook {
  return async () => {
    const resultado = await createReserva(orcamento.dynamo, {
      tarefaId: orcamento.tarefaId,
      rota: preco.id,
      valor: preco.valor,
    });
    if (!resultado.ok) {
      throw isRecusaDoOrcamento(resultado.motivo)
        ? new OrcamentoRecusadoError(resultado.motivo, resultado.erro)
        : new FalhaDoOrcamentoError(resultado.motivo, resultado.erro);
    }
    tentativa.reserva = resultado.reserva;
    return undefined;
  };
}

function createRegistroDaAutorizacao(
  orcamento: Orcamento,
  tentativa: Tentativa,
): (autorizacao: Autorizacao) => Promise<void> {
  return async ({ nonce, validBefore }) => {
    const { reserva } = tentativa;
    if (reserva === undefined) {
      throw new FalhaDoOrcamentoError(
        'reserva_nao_pendente',
        'Sem reserva no orçamento; a compra não será assinada.',
      );
    }
    const resultado = await registerAutorizacao(orcamento.dynamo, reserva, { nonce, validBefore });
    if (!resultado.ok) {
      throw new FalhaDoOrcamentoError(resultado.motivo, resultado.erro);
    }
  };
}

async function liberarSemAssinatura(
  orcamento: Orcamento,
  tentativa: Tentativa,
  aoFalhar: ((erro: string) => void) | undefined,
): Promise<void> {
  const { reserva } = tentativa;
  if (reserva === undefined || tentativa.assinada) {
    return;
  }
  tentativa.reserva = undefined;
  const resultado = await releaseReserva(orcamento.dynamo, reserva);
  if (!resultado.ok) {
    aoFalhar?.(
      `A reserva ${reserva.id} não foi liberada e prende ${String(reserva.valor)} unidades até a conferência: ${resultado.erro}`,
    );
  }
}

export function createClientePagador(opcoes: OpcoesDoClientePagador): FetchPagador {
  const { kms, carteira, payTo, sellerUrl, orcamento, agora, aoFalharLiberacao } = opcoes;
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
    const tentativa: Tentativa = { falha: undefined, reserva: undefined, assinada: false };
    const signer = createSignerKms({
      kms,
      keyId: carteira.keyId,
      endereco: carteira.endereco,
      payTo,
      valor,
      antesDeAssinar: createRegistroDaAutorizacao(orcamento, tentativa),
      ...(agora === undefined ? {} : { agora }),
    });
    const signerRegistrado = {
      address: signer.address,
      async signTypedData(dados: Parameters<typeof signer.signTypedData>[0]) {
        const assinatura = await signer.signTypedData(dados);
        tentativa.assinada = true;
        return assinatura;
      },
    };
    const ganchosAntesDeAssinar = [
      createValidacaoAntesDeAssinar({ payTo, valor }),
      createReservaAntesDeAssinar(orcamento, preco, tentativa),
    ];
    const x402 = new x402Client().register(REDE, new ExactEvmScheme(signerRegistrado));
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
      await liberarSemAssinatura(orcamento, tentativa, aoFalharLiberacao);
      throw tentativa.falha ?? erro;
    }
  };
}
