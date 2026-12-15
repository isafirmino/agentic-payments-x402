import { listReservas } from 'buyer/src/reserva.js';
import { createTarefa } from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import { TETO_PADRAO, parseTeto } from 'buyer/src/teto.js';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import type { InvocarAgente } from './agente.js';
import { authenticateUsuario, checkDonoDaTarefa } from './acesso.js';
import type { Ambiente } from './ambiente.js';
import { limitCorpo, readCorpo, requireJson } from './corpo.js';
import { respondErro, respondPedidoInvalido, respondTabelaIndisponivel } from './erro.js';
import { logRequisicoes } from './log.js';
import type { EscreverLog } from './log.js';
import { sendMensagem } from './mensagens.js';
import { getPassageiro } from './passageiro.js';
import { cancelReservaDoUsuario, createReserva } from './reservas.js';
import { buildResumo } from './resumo.js';
import type { VerificadorDeToken } from './token.js';

const ATRASO_DA_EVIDENCIA_MS = 10 * 60 * 60 * 1000;

export interface Dependencias {
  verificar: VerificadorDeToken;
  dynamo: ClienteDynamo;
  invocar: InvocarAgente;
  origemDoFrontend?: string;
  escreverLog?: EscreverLog;
  agora?: () => Date;
}

const esquemaDaNovaTarefa = z.strictObject({ teto: z.string().optional() });

export function createApp(dependencias: Dependencias): Hono<Ambiente> {
  const { verificar, dynamo, invocar, origemDoFrontend } = dependencias;
  const agora = dependencias.agora ?? (() => new Date(Date.now() - ATRASO_DA_EVIDENCIA_MS));
  const app = new Hono<Ambiente>();

  app.use(logRequisicoes(dependencias.escreverLog ?? console.log));
  app.use(async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  if (origemDoFrontend !== undefined) {
    app.use(
      cors({
        origin: origemDoFrontend,
        allowMethods: ['GET', 'POST'],
        allowHeaders: ['Authorization', 'Content-Type'],
      }),
    );
  }
  app.use('/tarefas/*', authenticateUsuario(verificar));
  app.use('/passageiro/*', authenticateUsuario(verificar));

  app.get('/passageiro', async (c) => {
    const resultado = await getPassageiro(dynamo, c.get('usuarioId'));
    return resultado.ok
      ? c.json(resultado.passageiro)
      : respondTabelaIndisponivel(c, resultado.erro);
  });

  app.post('/passageiro/reservas/:id/cancelamento', (c) =>
    cancelReservaDoUsuario(c, dynamo, agora()),
  );

  app.post('/tarefas', requireJson(), limitCorpo(), async (c) => {
    const leitura = await readCorpo(c);
    if (!leitura.ok) {
      return respondPedidoInvalido(c, 400, 'json', 'O corpo não é um JSON válido.');
    }
    const pedido = esquemaDaNovaTarefa.safeParse(leitura.corpo);
    if (!pedido.success) {
      return respondPedidoInvalido(
        c,
        400,
        'esquema',
        'O pedido aceita só o campo teto, em texto decimal, como "0,05".',
      );
    }
    const { teto } = pedido.data;
    const unidades =
      teto === undefined ? { ok: true as const, unidades: TETO_PADRAO } : parseTeto(teto);
    if (!unidades.ok) {
      return respondPedidoInvalido(c, 400, 'teto', unidades.erro);
    }
    const criada = await createTarefa(dynamo, {
      teto: unidades.unidades,
      usuarioId: c.get('usuarioId'),
      agora: agora(),
    });
    if (!criada.ok) {
      return respondTabelaIndisponivel(c, criada.erro);
    }
    c.set('tarefaCriada', criada.tarefa.id);
    return c.json(buildResumo(criada.tarefa), 201);
  });

  app.get('/tarefas/:id', checkDonoDaTarefa(dynamo), async (c) => {
    const tarefa = c.get('tarefa');
    const listagem = await listReservas(dynamo, tarefa.id);
    if (!listagem.ok) {
      return respondTabelaIndisponivel(c, listagem.erro);
    }
    return c.json(buildResumo(tarefa, listagem.reservas, listagem.ilegiveis));
  });

  app.post('/tarefas/:id/mensagens', requireJson(), limitCorpo(), checkDonoDaTarefa(dynamo), (c) =>
    sendMensagem(c, { dynamo, invocar, agora }),
  );

  app.post('/tarefas/:id/reservas', requireJson(), limitCorpo(), checkDonoDaTarefa(dynamo), (c) =>
    createReserva(c, dynamo, agora()),
  );

  app.notFound((c) => respondPedidoInvalido(c, 404, 'caminho', 'Caminho fora do contrato da API.'));
  app.onError((erro, c) =>
    respondErro(
      c,
      500,
      { tipo: 'indisponivel', motivo: 'interno', mensagem: 'Falha interna da API.' },
      erro.name,
    ),
  );

  return app;
}
