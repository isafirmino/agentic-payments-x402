import { describe, expect, it } from 'vitest';
import { createSimulador, parseInstante } from '../src/simulador.js';

const INSTANTE = new Date('2026-12-14T10:00:00-03:00');

describe('createSimulador', () => {
  const app = createSimulador(INSTANTE);

  it('entrega os dados do seller sem pagamento, na data pedida', async () => {
    const resposta = await app.request('/bilheteria/cotacoes');
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toMatchObject({ fonte: 'bilheteria', data: '2026-12-14' });
  });

  it.each(['/saude', '/catalogo', '/agenda/cotacoes?data=2026-12-15'])(
    'responde %s',
    async (caminho) => {
      expect((await app.request(caminho)).status).toBe(200);
    },
  );

  it('mantém a validação do seller e recusa rota desconhecida', async () => {
    expect((await app.request('/bilheteria/cotacoes?pessoas=0')).status).toBe(400);
    expect((await app.request('/nada')).status).toBe(404);
  });
});

describe('parseInstante', () => {
  it('aceita só instante completo, com fuso', () => {
    expect(parseInstante('2026-12-14T10:00:00-03:00')).toEqual(INSTANTE);
    for (const valor of [
      undefined,
      '',
      '2026-12-14',
      '2026-12-14T10:00:00',
      '2026-13-14T10:00:00Z',
    ]) {
      expect(parseInstante(valor)).toBeUndefined();
    }
  });
});
