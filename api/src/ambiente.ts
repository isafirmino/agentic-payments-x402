import type { Tarefa } from 'buyer/src/tarefa.js';

export interface RecusaRegistrada {
  tipo: string;
  motivo: string;
  detalhe?: string;
}

export interface Ambiente {
  Variables: {
    usuarioId: string;
    tarefa: Tarefa;
    tarefaCriada?: string;
    recusa?: RecusaRegistrada;
    fluxo?: Promise<void>;
    closeFluxo?: () => void;
  };
}
