import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Ambiente } from './ambiente.js';

export type TipoDeErro =
  'pedido_invalido' | 'nao_autenticado' | 'orcamento' | 'indisponivel' | 'agente' | 'reserva';

export interface Erro {
  tipo: TipoDeErro;
  motivo: string;
  mensagem: string;
}

export function respondErro(
  c: Context<Ambiente>,
  status: ContentfulStatusCode,
  erro: Erro,
  detalhe?: string,
): Response {
  c.set('recusa', {
    tipo: erro.tipo,
    motivo: erro.motivo,
    ...(detalhe === undefined ? {} : { detalhe }),
  });
  return c.json({ erro }, status);
}

export function respondPedidoInvalido(
  c: Context<Ambiente>,
  status: ContentfulStatusCode,
  motivo: string,
  mensagem: string,
): Response {
  return respondErro(c, status, { tipo: 'pedido_invalido', motivo, mensagem });
}

export function respondTarefaInexistente(c: Context<Ambiente>, detalhe: string): Response {
  return respondErro(
    c,
    404,
    { tipo: 'orcamento', motivo: 'tarefa_inexistente', mensagem: 'Tarefa inexistente.' },
    detalhe,
  );
}

export function respondTabelaIndisponivel(c: Context<Ambiente>, detalhe: string): Response {
  return respondErro(
    c,
    503,
    {
      tipo: 'indisponivel',
      motivo: 'tabela',
      mensagem: 'Não foi possível acessar as tarefas agora. Tente de novo em instantes.',
    },
    detalhe,
  );
}
