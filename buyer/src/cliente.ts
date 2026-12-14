import { x402Client } from '@x402/core/client';
import type { BeforePaymentCreationHook } from '@x402/core/client';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { wrapFetchWithPayment } from '@x402/fetch';
import type { ConsultaBlockchain } from './blockchain.js';
import { reconcileReservas, registerHashDaBlockchain } from './conferencia.js';
import { NOME_DA_TABELA } from './config.js';
import type { Carteira } from './kms.js';
import { getPrecoDaRota } from './precos.js';
import type { PrecoDaRota } from './precos.js';
import {
  FalhaDoOrcamentoError,
  OrcamentoRecusadoError,
  confirmReserva,
  createReserva,
  isRecusaDoOrcamento,
  buildChaveDaReserva,
  markReservaIncerta,
  readReserva,
  registerAutorizacao,
  releaseReserva,
} from './reserva.js';
import type { EstadoDaReserva, Reserva, ReservaAssinada } from './reserva.js';
import { createSignerKms } from './signer.js';
import type { Autorizacao, ClienteKmsAssinatura } from './signer.js';
import type { ClienteDynamo } from './tarefa.js';
import { OfertaRecusadaError, REDE, createValidacaoAntesDeAssinar } from './validate-oferta.js';

export interface Orcamento {
  dynamo: ClienteDynamo;
  tarefaId: string;
  consulta: ConsultaBlockchain;
}

export interface CompraConcluida {
  reservaId: string;
  rota: string;
  valor: bigint;
  estado: EstadoDaReserva | 'desconhecido';
  hash?: `0x${string}`;
}

export interface OpcoesDoClientePagador {
  kms: ClienteKmsAssinatura;
  carteira: Carteira;
  payTo: `0x${string}`;
  sellerUrl: string;
  orcamento: Orcamento;
  fetch?: typeof globalThis.fetch;
  agora?: () => number;
  aoAvisar?: (mensagem: string) => void;
  aoConcluirCompra?: (compra: CompraConcluida) => void;
}

export type FetchPagador = (entrada: string | URL, init?: RequestInit) => Promise<Response>;

interface Tentativa {
  falha: Error | undefined;
  reserva: Reserva | undefined;
  autorizacao: { nonce: `0x${string}`; validBefore: number; criadaEm: string } | undefined;
  assinada: boolean;
}

type Aviso = ((mensagem: string) => void) | undefined;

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
  carteira: `0x${string}`,
  preco: PrecoDaRota,
  tentativa: Tentativa,
  aoAvisar: Aviso,
): BeforePaymentCreationHook {
  return async () => {
    const conferencia = await reconcileReservas({
      dynamo: orcamento.dynamo,
      consulta: orcamento.consulta,
      carteira,
      tarefaId: orcamento.tarefaId,
      buscarHashes: false,
    });
    if (!conferencia.ok) {
      aoAvisar?.(`Conferência das reservas não concluída: ${conferencia.erro}`);
    } else {
      conferencia.resumo.avisos.forEach((aviso) => aoAvisar?.(aviso));
    }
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
    tentativa.autorizacao = {
      nonce,
      validBefore: Number(validBefore),
      criadaEm: new Date().toISOString(),
    };
  };
}

function getSucessoDeclarado(resposta: Response): { transacao: string } | undefined {
  const cabecalho = resposta.headers.get('PAYMENT-RESPONSE');
  if (!resposta.ok || cabecalho === null) {
    return undefined;
  }
  try {
    const liquidacao = decodePaymentResponseHeader(cabecalho);
    return liquidacao.success && typeof liquidacao.transaction === 'string'
      ? { transacao: liquidacao.transaction }
      : undefined;
  } catch {
    return undefined;
  }
}

interface Conclusao {
  orcamento: Orcamento;
  carteira: `0x${string}`;
  tentativa: Tentativa;
  aoAvisar: Aviso;
  aoConcluir: ((compra: CompraConcluida) => void) | undefined;
}

async function readEstadoGravado(
  orcamento: Orcamento,
  reserva: Reserva,
): Promise<EstadoDaReserva | 'desconhecido'> {
  try {
    const { Item } = await orcamento.dynamo.send(
      new GetCommand({
        TableName: NOME_DA_TABELA,
        Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
        ConsistentRead: true,
      }),
    );
    const gravada = Item === undefined ? undefined : readReserva(reserva.tarefaId, Item);
    return gravada?.estado ?? 'desconhecido';
  } catch {
    return 'desconhecido';
  }
}

async function concludeIncerta(
  { orcamento, aoAvisar, aoConcluir }: Conclusao,
  reserva: ReservaAssinada,
): Promise<void> {
  const incerta = await markReservaIncerta(orcamento.dynamo, reserva);
  const estado = incerta.ok ? 'incerta' : await readEstadoGravado(orcamento, reserva);
  if (!incerta.ok) {
    aoAvisar?.(
      `A reserva ${reserva.id} não foi marcada como incerta e está ${estado}: ${incerta.erro}`,
    );
  }
  const { id, rota, valor } = reserva;
  aoConcluir?.({ reservaId: id, rota, valor, estado });
}

async function concludeCompra(conclusao: Conclusao, resposta: Response | undefined): Promise<void> {
  const { orcamento, carteira, tentativa, aoAvisar, aoConcluir } = conclusao;
  const { reserva, autorizacao } = tentativa;
  if (reserva === undefined || autorizacao === undefined) {
    return;
  }
  const assinada: ReservaAssinada = { ...reserva, nonce: autorizacao.nonce };
  const declarado = resposta === undefined ? undefined : getSucessoDeclarado(resposta);
  if (declarado === undefined) {
    await concludeIncerta(conclusao, assinada);
    return;
  }
  const usada = await orcamento.consulta.isAutorizacaoUsada(carteira, autorizacao.nonce);
  if (!usada.ok || !usada.valor) {
    if (!usada.ok) {
      aoAvisar?.(`Sucesso declarado pelo seller ainda sem prova na blockchain: ${usada.erro}`);
    }
    await concludeIncerta(conclusao, assinada);
    return;
  }
  const confirmada = await confirmReserva(orcamento.dynamo, assinada);
  if (!confirmada.ok) {
    const estado = await readEstadoGravado(orcamento, reserva);
    if (estado !== 'confirmada') {
      aoAvisar?.(
        `A reserva ${reserva.id} foi usada na blockchain, mas não foi confirmada e está ${estado}: ${confirmada.erro}`,
      );
    }
    aoConcluir?.({ reservaId: reserva.id, rota: reserva.rota, valor: reserva.valor, estado });
    return;
  }
  const hash = await registerHashDaBlockchain({
    dynamo: orcamento.dynamo,
    consulta: orcamento.consulta,
    carteira,
    reserva: { ...assinada, criadaEm: autorizacao.criadaEm, validBefore: autorizacao.validBefore },
    candidato: declarado.transacao,
  });
  if (!hash.ok) {
    aoAvisar?.(`A reserva ${reserva.id} foi confirmada com o hash pendente: ${hash.erro}`);
  }
  aoConcluir?.({
    reservaId: reserva.id,
    rota: reserva.rota,
    valor: reserva.valor,
    estado: 'confirmada',
    ...(hash.ok ? { hash: hash.hash } : {}),
  });
}

async function liberarSemAssinatura(
  orcamento: Orcamento,
  tentativa: Tentativa,
  aoFalhar: Aviso,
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
  const { kms, carteira, payTo, sellerUrl, orcamento, agora, aoAvisar, aoConcluirCompra } = opcoes;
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
    const tentativa: Tentativa = {
      falha: undefined,
      reserva: undefined,
      autorizacao: undefined,
      assinada: false,
    };
    const conclusao: Conclusao = {
      orcamento,
      carteira: carteira.endereco,
      tentativa,
      aoAvisar,
      aoConcluir: aoConcluirCompra,
    };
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
      createReservaAntesDeAssinar(orcamento, carteira.endereco, preco, tentativa, aoAvisar),
    ];
    const x402 = new x402Client().register(REDE, new ExactEvmScheme(signerRegistrado));
    for (const gancho of ganchosAntesDeAssinar) {
      x402.onBeforePaymentCreation(capturarFalha(gancho, tentativa));
    }
    x402.onPaymentCreationFailure(({ error }) => {
      tentativa.falha = error;
      return Promise.resolve(undefined);
    });
    let resposta: Response;
    try {
      resposta = await wrapFetchWithPayment(fetchBase, x402)(entrada, init);
    } catch (erro) {
      if (tentativa.assinada) {
        await concludeCompra(conclusao, undefined);
      } else {
        await liberarSemAssinatura(orcamento, tentativa, aoAvisar);
      }
      throw tentativa.falha ?? erro;
    }
    if (tentativa.assinada) {
      await concludeCompra(conclusao, resposta);
    }
    return resposta;
  };
}
