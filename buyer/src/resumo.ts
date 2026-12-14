import type { ResumoDaConferencia } from './conferencia.js';
import type { Tarefa } from './tarefa.js';
import { formatUsdc } from './teto.js';

export function formatResumoDaConferencia(tarefaId: string, resumo: ResumoDaConferencia): string {
  const { confirmadas, liberadas, aguardando, mantidas, hashes } = resumo;
  return `Conferência da tarefa ${tarefaId}: ${String(confirmadas)} confirmada(s), ${String(liberadas)} liberada(s), ${String(aguardando)} aguardando o prazo, ${String(mantidas)} mantida(s) por falha do RPC, ${String(hashes)} hash(es) gravado(s).`;
}

export function formatSaldoDaTarefa(
  tarefa: Pick<Tarefa, 'teto' | 'disponivel' | 'reservado' | 'gastoConfirmado'>,
): string {
  const { teto, disponivel, reservado, gastoConfirmado } = tarefa;
  return `Teto ${formatUsdc(teto)} USDC: ${formatUsdc(gastoConfirmado)} gasto confirmado, ${formatUsdc(reservado)} reservado, ${formatUsdc(disponivel)} disponível.`;
}
