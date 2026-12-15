import type { FacilitatorClient } from '@x402/core/server';
import { Hono } from 'hono';
import type { Config } from './config.js';
import { respondErro } from './erro.js';
import { logRequisicoes } from './log.js';
import { OFERTAS } from './ofertas.js';
import { getAgenda, validateAgenda } from './rotas/agenda.js';
import { getBilheteria, validateBilheteria } from './rotas/bilheteria.js';
import { getCatalogo } from './rotas/catalogo.js';
import { getMobilidade, validateMobilidade } from './rotas/mobilidade.js';
import { buildPagamento } from './x402.js';
import type { EscreverLog } from './log.js';

const ATRASO_DA_EVIDENCIA_MS = 10 * 60 * 60 * 1000;

export interface Dependencias {
  config: Config;
  escreverLog?: EscreverLog;
  agora?: () => Date;
  facilitador: FacilitatorClient;
}

export function createApp(dependencias: Dependencias): Hono {
  const app = new Hono();

  const escreverLog = dependencias.escreverLog ?? console.log;

  app.use(logRequisicoes(escreverLog));

  app.get('/saude', (c) => c.json({ status: 'ok' }));
  const agora = dependencias.agora ?? (() => new Date(Date.now() - ATRASO_DA_EVIDENCIA_MS));

  app.get('/catalogo', getCatalogo(agora));
  const pagamento = buildPagamento(dependencias.config, dependencias.facilitador, escreverLog);

  app.get(OFERTAS.agenda.rota, validateAgenda(agora), pagamento, getAgenda());
  app.get(OFERTAS.bilheteria.rota, validateBilheteria(), pagamento, getBilheteria(agora));
  app.get(OFERTAS.mobilidade.rota, validateMobilidade(), pagamento, getMobilidade(agora));

  app.notFound((c) => respondErro(c, 404, 'rota_inexistente', 'Rota não encontrada.'));
  app.onError((erro, c) => {
    escreverLog(JSON.stringify({ rota: c.req.path, falha: erro.name, detalhe: erro.message }));
    return respondErro(c, 500, 'erro_interno', 'Erro interno do seller.');
  });

  return app;
}
