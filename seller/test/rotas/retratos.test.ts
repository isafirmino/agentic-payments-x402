import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp, requestPago } from '../apoio.js';

interface Retrato {
  pedido: string;
  status: number;
  dado: unknown;
}

function readRetrato(nome: string): Retrato {
  return JSON.parse(
    readFileSync(new URL(`../../../contrato/dados/${nome}.json`, import.meta.url), 'utf8'),
  ) as Retrato;
}

describe('retratos das respostas pagas usados pelo agente', () => {
  it.each(['agenda', 'bilheteria', 'mobilidade'])(
    '%s é igual à resposta servida no mesmo instante',
    async (nome) => {
      const retrato = readRetrato(nome);
      const { app } = buildApp(new Date('2026-12-14T15:00:00Z'));
      const resposta = await requestPago(app, retrato.pedido);
      expect(resposta.status).toBe(retrato.status);
      expect(await resposta.json()).toEqual(retrato.dado);
    },
  );
});
