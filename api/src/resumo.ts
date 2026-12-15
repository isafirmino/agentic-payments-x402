import type { ReservaGravada } from 'buyer/src/reserva.js';
import type { Tarefa } from 'buyer/src/tarefa.js';

export interface CompraDoResumo {
  reservaId: string;
  rota: string;
  valor: string;
  estado: string;
  criadaEm: string;
  hash?: string;
}

export interface ResumoDaTarefa {
  tarefaId: string;
  teto: string;
  disponivel: string;
  reservado: string;
  gastoConfirmado: string;
  compras: CompraDoResumo[];
  avisos: string[];
}

export function buildResumo(
  tarefa: Tarefa,
  reservas: ReservaGravada[] = [],
  ilegiveis = 0,
): ResumoDaTarefa {
  return {
    tarefaId: tarefa.id,
    teto: String(tarefa.teto),
    disponivel: String(tarefa.disponivel),
    reservado: String(tarefa.reservado),
    gastoConfirmado: String(tarefa.gastoConfirmado),
    compras: reservas
      .toSorted((a, b) => a.criadaEm.localeCompare(b.criadaEm))
      .map((reserva) => ({
        reservaId: reserva.id,
        rota: reserva.rota,
        valor: String(reserva.valor),
        estado: reserva.estado,
        criadaEm: reserva.criadaEm,
        ...(reserva.hash === undefined ? {} : { hash: reserva.hash }),
      })),
    avisos:
      ilegiveis === 0
        ? []
        : [`${String(ilegiveis)} compra(s) com dados inválidos ficaram de fora da lista.`],
  };
}
