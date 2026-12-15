import { listReservas } from 'buyer/src/reserva.js';
import { getTarefa } from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import type { Context } from 'hono';
import { z } from 'zod';
import type { InvocarAgente, MotivoDaFalhaDoAgente } from './agente.js';
import type { Ambiente } from './ambiente.js';
import { readCorpo } from './corpo.js';
import { respondErro, respondPedidoInvalido } from './erro.js';
import { buildResumo } from './resumo.js';
import type { ResumoDaTarefa } from './resumo.js';

export const TAMANHO_MAXIMO_DA_PERGUNTA = 2000;

const SURROGATE_SOLTO = /\p{Cs}/u;
const CARACTERE_VISIVEL = /[^\p{C}\p{Z}]/u;

const esquemaDaMensagem = z.strictObject({
  pergunta: z
    .string()
    .trim()
    .max(TAMANHO_MAXIMO_DA_PERGUNTA)
    .refine((texto) => !SURROGATE_SOLTO.test(texto) && CARACTERE_VISIVEL.test(texto)),
});

export const AVISO_SEM_CONFERENCIA = 'Resumo sem conferência na blockchain agora.';
const AVISO_DE_COMPRA = 'Confira no resumo se houve compra.';
const MENSAGENS: Record<MotivoDaFalhaDoAgente, string> = {
  turno_em_andamento: 'Esta conversa já está respondendo a outra pergunta. Espere a resposta.',
  fora_do_ar: `O agente não respondeu. ${AVISO_DE_COMPRA}`,
  prazo: `O agente demorou demais para responder e pode ainda estar trabalhando. ${AVISO_DE_COMPRA}`,
  resposta_invalida: `O agente respondeu fora do esperado. ${AVISO_DE_COMPRA}`,
  falha_no_turno: `O agente não conseguiu concluir a resposta. ${AVISO_DE_COMPRA}`,
};

async function readResumoGravado(
  dynamo: ClienteDynamo,
  tarefaId: string,
): Promise<ResumoDaTarefa | null> {
  const resultado = await getTarefa(dynamo, tarefaId);
  const listagem = await listReservas(dynamo, tarefaId);
  if (!resultado.ok || !listagem.ok) {
    return null;
  }
  const resumo = buildResumo(resultado.tarefa, listagem.reservas, listagem.ilegiveis);
  return { ...resumo, avisos: [...resumo.avisos, AVISO_SEM_CONFERENCIA] };
}

export async function sendMensagem(
  c: Context<Ambiente>,
  dynamo: ClienteDynamo,
  invocar: InvocarAgente,
): Promise<Response> {
  const leitura = await readCorpo(c);
  if (!leitura.ok) {
    return respondPedidoInvalido(c, 400, 'json', 'O corpo não é um JSON válido.');
  }
  const pedido = esquemaDaMensagem.safeParse(leitura.corpo);
  if (!pedido.success) {
    return respondPedidoInvalido(
      c,
      400,
      'esquema',
      'O pedido aceita só o campo pergunta, com texto de 1 a 2000 caracteres.',
    );
  }
  const tarefaId = c.get('tarefa').id;
  const turno = await invocar({ tarefaId, pergunta: pedido.data.pergunta });
  if (!turno.ok && turno.motivo === 'turno_em_andamento') {
    const { motivo } = turno;
    return respondErro(c, 409, { tipo: 'agente', motivo, mensagem: MENSAGENS[motivo] });
  }
  const resumo = turno.resumo ?? (await readResumoGravado(dynamo, tarefaId));
  const detalhe = resumo === null ? { detalhe: 'resumo_indisponivel' } : {};
  if (!turno.ok) {
    const { motivo } = turno;
    c.set('recusa', { tipo: 'agente', motivo, ...detalhe });
    return c.json({ erro: { tipo: 'agente', motivo, mensagem: MENSAGENS[motivo] }, resumo }, 502);
  }
  if (resumo === null) {
    c.set('recusa', { tipo: 'indisponivel', motivo: 'tabela', ...detalhe });
  }
  return c.json({ resposta: turno.resposta, resumo });
}
