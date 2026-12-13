import { Hono } from 'hono';
import type { Config } from './config.js';
import { respondErro } from './erro.js';
import { logRequisicoes } from './log.js';
import { OFERTAS } from './ofertas.js';
import { getAgenda, validateAgenda } from './rotas/agenda.js';
import { getBilheteria, validateBilheteria } from './rotas/bilheteria.js';
import { getCatalogo } from './rotas/catalogo.js';
import { getMobilidade, validateMobilidade } from './rotas/mobilidade.js';
import type { EscreverLog } from './log.js';

export interface Dependencias {
  config: Config;
  escreverLog?: EscreverLog;
  agora?: () => Date;
}

export function createApp(dependencias: Dependencias): Hono {
  const app = new Hono();

  const escreverLog = dependencias.escreverLog ?? console.log;

  app.use(logRequisicoes(escreverLog));

  app.get('/saude', (c) => c.json({ status: 'ok' }));
  const agora = dependencias.agora ?? (() => new Date());

  app.get('/catalogo', getCatalogo(agora));
  app.get(OFERTAS.agenda.rota, validateAgenda(agora), getAgenda());
  app.get(OFERTAS.bilheteria.rota, validateBilheteria(), getBilheteria(agora));
  app.get(OFERTAS.mobilidade.rota, validateMobilidade(), getMobilidade(agora));

  app.notFound((c) => respondErro(c, 404, 'rota_inexistente', 'Rota não encontrada.'));
  app.onError((erro, c) => {
    escreverLog(JSON.stringify({ rota: c.req.path, falha: erro.name, detalhe: erro.message }));
    return respondErro(c, 500, 'erro_interno', 'Erro interno do seller.');
  });

  return app;
}
