import type { ConsultaBlockchain } from './blockchain.js';
import {
  FOLGA_APOS_VENCIMENTO_SEGUNDOS,
  IDADE_DE_ABANDONO_MS,
  confirmReserva,
  listReservas,
  registerHash,
  releaseReservaAbandonada,
  releaseReservaVencida,
} from './reserva.js';
import type { ReservaAssinada, ReservaGravada } from './reserva.js';
import type { ClienteDynamo } from './tarefa.js';

export interface PedidoDeConferencia {
  dynamo: ClienteDynamo;
  consulta: ConsultaBlockchain;
  carteira: `0x${string}`;
  tarefaId: string;
  agora?: Date;
  buscarHashes?: boolean;
}

export interface ResumoDaConferencia {
  confirmadas: number;
  liberadas: number;
  aguardando: number;
  mantidas: number;
  hashes: number;
  avisos: string[];
}

export type ResultadoConferencia =
  { ok: true; resumo: ResumoDaConferencia } | { ok: false; erro: string };

export interface PedidoDeHashDaReserva {
  dynamo: ClienteDynamo;
  consulta: ConsultaBlockchain;
  carteira: `0x${string}`;
  reserva: ReservaAssinada & { criadaEm: string; validBefore: number };
  candidato?: string;
}

export async function registerHashDaBlockchain({
  dynamo,
  consulta,
  carteira,
  reserva,
  candidato,
}: PedidoDeHashDaReserva): Promise<
  { ok: true; hash: `0x${string}` } | { ok: false; erro: string; indisponivel?: boolean }
> {
  const encontrado = await consulta.getHashDaAutorizacao({
    carteira,
    nonce: reserva.nonce,
    desde: Math.floor(Date.parse(reserva.criadaEm) / 1000),
    ate: reserva.validBefore,
    ...(candidato === undefined ? {} : { candidato }),
  });
  if (!encontrado.ok) {
    return encontrado;
  }
  if (encontrado.valor === undefined) {
    return { ok: false, erro: 'O log AuthorizationUsed ainda não foi encontrado.' };
  }
  const gravado = await registerHash(dynamo, reserva, encontrado.valor);
  return gravado.ok ? { ok: true, hash: encontrado.valor } : gravado;
}

function isAssinada(
  reserva: ReservaGravada,
): reserva is ReservaGravada & { nonce: `0x${string}`; validBefore: number } {
  return reserva.nonce !== undefined && reserva.validBefore !== undefined;
}

const MENSAGEM_RPC_INDISPONIVEL =
  'mantida sem consulta, porque a Base Sepolia falhou nesta conferência.';

interface Execucao {
  pedido: Required<Omit<PedidoDeConferencia, 'tarefaId'>>;
  resumo: ResumoDaConferencia;
  rpcIndisponivel: boolean;
}

async function registerHashNaConferencia(
  execucao: Execucao,
  reserva: ReservaGravada & { nonce: `0x${string}`; validBefore: number },
): Promise<void> {
  const { pedido, resumo } = execucao;
  if (!pedido.buscarHashes || execucao.rpcIndisponivel) {
    return;
  }
  const { dynamo, consulta, carteira } = pedido;
  const hash = await registerHashDaBlockchain({ dynamo, consulta, carteira, reserva });
  if (hash.ok) {
    resumo.hashes += 1;
  } else {
    execucao.rpcIndisponivel = hash.indisponivel === true;
    resumo.avisos.push(`Reserva ${reserva.id}: hash pendente. ${hash.erro}`);
  }
}

async function reconcileSemNonce(execucao: Execucao, reserva: ReservaGravada): Promise<void> {
  const { pedido, resumo } = execucao;
  const abandonada =
    reserva.estado === 'pendente' &&
    pedido.agora.getTime() - Date.parse(reserva.criadaEm) > IDADE_DE_ABANDONO_MS;
  if (!abandonada) {
    resumo.aguardando += 1;
    return;
  }
  const liberada = await releaseReservaAbandonada(pedido.dynamo, reserva, pedido.agora);
  if (liberada.ok) {
    resumo.liberadas += 1;
  } else {
    resumo.avisos.push(`Reserva ${reserva.id}: ${liberada.erro}`);
  }
}

async function reconcileAssinada(
  execucao: Execucao,
  reserva: ReservaGravada & { nonce: `0x${string}`; validBefore: number },
): Promise<void> {
  const { pedido, resumo } = execucao;
  const rotulo = `Reserva ${reserva.id}`;
  const liberavelApos = reserva.validBefore + FOLGA_APOS_VENCIMENTO_SEGUNDOS;
  if (Math.floor(pedido.agora.getTime() / 1000) <= liberavelApos) {
    resumo.aguardando += 1;
    return;
  }
  if (execucao.rpcIndisponivel) {
    resumo.mantidas += 1;
    resumo.avisos.push(`${rotulo} ${MENSAGEM_RPC_INDISPONIVEL}`);
    return;
  }
  const uso = await pedido.consulta.getUsoAposVencimento(
    pedido.carteira,
    reserva.nonce,
    liberavelApos,
  );
  if (!uso.ok) {
    execucao.rpcIndisponivel = true;
    resumo.mantidas += 1;
    resumo.avisos.push(`${rotulo} mantida: ${uso.erro}`);
    return;
  }
  if (uso.valor === 'no_prazo') {
    resumo.aguardando += 1;
    return;
  }
  if (uso.valor === 'usada') {
    const confirmada = await confirmReserva(pedido.dynamo, reserva, pedido.agora);
    if (!confirmada.ok) {
      resumo.avisos.push(`${rotulo}: ${confirmada.erro}`);
      return;
    }
    resumo.confirmadas += 1;
    await registerHashNaConferencia(execucao, reserva);
    return;
  }
  const liberada = await releaseReservaVencida(pedido.dynamo, reserva, pedido.agora);
  if (liberada.ok) {
    resumo.liberadas += 1;
  } else {
    resumo.avisos.push(`${rotulo}: ${liberada.erro}`);
  }
}

export async function reconcileReservas({
  dynamo,
  consulta,
  carteira,
  tarefaId,
  agora = new Date(),
  buscarHashes = true,
}: PedidoDeConferencia): Promise<ResultadoConferencia> {
  const listagem = await listReservas(dynamo, tarefaId);
  if (!listagem.ok) {
    return listagem;
  }
  const execucao: Execucao = {
    pedido: { dynamo, consulta, carteira, agora, buscarHashes },
    resumo: { confirmadas: 0, liberadas: 0, aguardando: 0, mantidas: 0, hashes: 0, avisos: [] },
    rpcIndisponivel: false,
  };
  if (listagem.ilegiveis > 0) {
    execucao.resumo.avisos.push(
      `${String(listagem.ilegiveis)} reserva(s) com dados inválidos ficaram de fora da conferência.`,
    );
  }
  for (const reserva of listagem.reservas) {
    if (reserva.estado === 'liberada') {
      continue;
    }
    if (!isAssinada(reserva)) {
      await reconcileSemNonce(execucao, reserva);
    } else if (reserva.estado === 'confirmada') {
      if (reserva.hash === undefined) {
        await registerHashNaConferencia(execucao, reserva);
      }
    } else {
      await reconcileAssinada(execucao, reserva);
    }
  }
  return { ok: true, resumo: execucao.resumo };
}
