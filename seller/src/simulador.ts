import { Hono } from 'hono';
import { respondErro } from './erro.js';
import { OFERTAS } from './ofertas.js';
import { getAgenda, validateAgenda } from './rotas/agenda.js';
import { getBilheteria, validateBilheteria } from './rotas/bilheteria.js';
import { getCatalogo } from './rotas/catalogo.js';
import { getMobilidade, validateMobilidade } from './rotas/mobilidade.js';

const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/;

export function parseInstante(valor: string | undefined): Date | undefined {
  if (valor === undefined || !INSTANTE.test(valor)) {
    return undefined;
  }
  const instante = new Date(valor);
  return Number.isNaN(instante.getTime()) ? undefined : instante;
}

export function createSimulador(instante: Date): Hono {
  const app = new Hono();
  const agora = () => instante;
  app.get('/saude', (c) => c.json({ status: 'simulado' }));
  app.get('/catalogo', getCatalogo(agora));
  app.get(OFERTAS.agenda.rota, validateAgenda(agora), getAgenda());
  app.get(OFERTAS.bilheteria.rota, validateBilheteria(), getBilheteria(agora));
  app.get(OFERTAS.mobilidade.rota, validateMobilidade(), getMobilidade(agora));
  app.notFound((c) => respondErro(c, 404, 'rota_inexistente', 'Rota não encontrada.'));
  return app;
}
