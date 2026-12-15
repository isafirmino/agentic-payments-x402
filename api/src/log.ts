import { ID_DA_TAREFA } from 'buyer/src/tarefa.js';
import type { MiddlewareHandler } from 'hono';
import type { Ambiente } from './ambiente.js';

export type EscreverLog = (linha: string) => void;

const CAMINHO_DA_TAREFA = /^\/tarefas\/([^/]+)(\/mensagens|\/reservas)?$/;
const CAMINHO_DO_CANCELAMENTO = /^\/passageiro\/reservas\/[^/]+\/cancelamento$/;

export function describeCaminho(caminho: string): { rota: string; tarefaId?: string } {
  if (caminho === '/tarefas') {
    return { rota: '/tarefas' };
  }
  if (caminho === '/passageiro') {
    return { rota: '/passageiro' };
  }
  if (CAMINHO_DO_CANCELAMENTO.test(caminho)) {
    return { rota: '/passageiro/reservas/{id}/cancelamento' };
  }
  const [, id, mensagens = ''] = CAMINHO_DA_TAREFA.exec(caminho) ?? [];
  if (id === undefined) {
    return { rota: 'desconhecida' };
  }
  return { rota: `/tarefas/{id}${mensagens}`, ...(ID_DA_TAREFA.test(id) ? { tarefaId: id } : {}) };
}

export function logRequisicoes(escrever: EscreverLog): MiddlewareHandler<Ambiente> {
  return async (c, next) => {
    const inicio = performance.now();
    await next();
    const writeLinha = (): void => {
      const tarefaCriada = c.get('tarefaCriada');
      escrever(
        JSON.stringify({
          metodo: c.req.method,
          ...describeCaminho(c.req.path),
          ...(tarefaCriada === undefined ? {} : { tarefaId: tarefaCriada }),
          status: c.res.status,
          duracaoMs: Math.round(performance.now() - inicio),
          ...c.get('recusa'),
        }),
      );
    };
    const fluxo = c.get('fluxo');
    if (fluxo === undefined) {
      writeLinha();
      return;
    }
    void fluxo.then(() => {
      writeLinha();
      c.get('closeFluxo')?.();
    });
  };
}
