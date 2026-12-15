import { listReservas } from 'buyer/src/reserva.js';
import { getTarefa } from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import type { Context } from 'hono';
import { z } from 'zod';
import type {
  InvocarAgente,
  MotivoDaFalhaDoAgente,
  PedidoDoTurno,
  ResultadoDoTurno,
} from './agente.js';
import type { Ambiente } from './ambiente.js';
import { readCorpo } from './corpo.js';
import { respondErro, respondPedidoInvalido } from './erro.js';
import type { Erro } from './erro.js';
import { saveOferta } from './oferta.js';
import type { Oferta } from './oferta.js';
import { getPassageiro } from './passageiro.js';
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

export interface DependenciasDaMensagem {
  dynamo: ClienteDynamo;
  invocar: InvocarAgente;
  agora: () => Date;
}

interface DesfechoDoTurno {
  erro: Erro | null;
  resposta: string;
  resumo: ResumoDaTarefa | null;
  oferta?: Oferta;
}

async function finishTurno(
  c: Context<Ambiente>,
  dependencias: DependenciasDaMensagem,
  turno: ResultadoDoTurno,
): Promise<DesfechoDoTurno> {
  const { dynamo, agora } = dependencias;
  const resumo = turno.resumo ?? (await readResumoGravado(dynamo, c.get('tarefa').id));
  const detalhe = resumo === null ? { detalhe: 'resumo_indisponivel' } : {};
  if (!turno.ok) {
    const { motivo } = turno;
    c.set('recusa', { tipo: 'agente', motivo, ...detalhe });
    return {
      erro: { tipo: 'agente', motivo, mensagem: MENSAGENS[motivo] },
      resposta: '',
      resumo,
    };
  }
  if (resumo === null) {
    c.set('recusa', { tipo: 'indisponivel', motivo: 'tabela', ...detalhe });
  }
  const desfecho = { erro: null, resposta: turno.resposta, resumo };
  if (turno.oferta === undefined) {
    return desfecho;
  }
  const gravada = await saveOferta(dynamo, c.get('tarefa').id, turno.oferta, agora());
  if (!gravada.ok) {
    c.set('recusa', { tipo: 'indisponivel', motivo: 'tabela', detalhe: 'oferta_nao_gravada' });
    return desfecho;
  }
  return { ...desfecho, oferta: gravada.oferta };
}

async function respondTurno(
  c: Context<Ambiente>,
  dependencias: DependenciasDaMensagem,
  turno: ResultadoDoTurno,
): Promise<Response> {
  if (!turno.ok && turno.motivo === 'turno_em_andamento') {
    const { motivo } = turno;
    return respondErro(c, 409, { tipo: 'agente', motivo, mensagem: MENSAGENS[motivo] });
  }
  const { erro, resposta, ...resto } = await finishTurno(c, dependencias, turno);
  return erro === null ? c.json({ resposta, ...resto }) : c.json({ erro, ...resto }, 502);
}

async function streamTurno(
  c: Context<Ambiente>,
  dependencias: DependenciasDaMensagem,
  pedido: PedidoDoTurno,
): Promise<Response> {
  const codificador = new TextEncoder();
  const fluxo = new TransformStream<Uint8Array, Uint8Array>(
    {},
    { highWaterMark: Infinity },
    { highWaterMark: Infinity },
  );
  const escritor = fluxo.writable.getWriter();
  escritor.closed.catch(() => undefined);
  const writeEvento = (evento: unknown): void => {
    escritor
      .write(codificador.encode(`data: ${JSON.stringify(evento)}\n\n`))
      .catch(() => undefined);
  };
  let startFluxo: (inicio: 'fluxo') => void = () => undefined;
  const primeiroEvento = new Promise<'fluxo'>((resolve) => {
    startFluxo = resolve;
  });
  const turno = dependencias.invocar(pedido, (evento) => {
    writeEvento(evento);
    startFluxo('fluxo');
  });
  const inicio = await Promise.race([primeiroEvento, turno]);
  if (inicio !== 'fluxo' && !inicio.ok) {
    return respondTurno(c, dependencias, inicio);
  }
  c.set(
    'fluxo',
    turno
      .then((resultado) => finishTurno(c, dependencias, resultado))
      .then(({ erro, resumo, oferta }) => {
        writeEvento({ fim: { erro, resumo, ...(oferta === undefined ? {} : { oferta }) } });
      })
      .catch((erro: unknown) => {
        c.set('recusa', {
          tipo: 'indisponivel',
          motivo: 'interno',
          detalhe: erro instanceof Error ? erro.name : 'desconhecido',
        });
      }),
  );
  c.set('closeFluxo', () => {
    escritor.close().catch(() => undefined);
  });
  return c.body(fluxo.readable, 200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
  });
}

export async function sendMensagem(
  c: Context<Ambiente>,
  dependencias: DependenciasDaMensagem,
): Promise<Response> {
  const leitura = await readCorpo(c);
  if (!leitura.ok) {
    return respondPedidoInvalido(c, 400, 'json', 'O corpo não é um JSON válido.');
  }
  const corpo = esquemaDaMensagem.safeParse(leitura.corpo);
  if (!corpo.success) {
    return respondPedidoInvalido(
      c,
      400,
      'esquema',
      'O pedido aceita só o campo pergunta, com texto de 1 a 2000 caracteres.',
    );
  }
  const emFluxo = c.req.header('Accept')?.includes('text/event-stream') === true;
  const passageiro = emFluxo ? await getPassageiro(dependencias.dynamo, c.get('usuarioId')) : null;
  const pedido = {
    tarefaId: c.get('tarefa').id,
    pergunta: corpo.data.pergunta,
    ...(passageiro?.ok === true ? { saldoCentavos: passageiro.passageiro.saldoCentavos } : {}),
  };
  if (emFluxo) {
    return streamTurno(c, dependencias, pedido);
  }
  return respondTurno(c, dependencias, await dependencias.invocar(pedido));
}
