import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildUrlDaBilheteria, buildUrlDaMobilidade } from '../src/consultas.js';
import { getPrecoDaRota } from '../src/precos.js';

const SELLER = 'http://localhost:3000';
const TESTE_DO_SELLER = readFileSync(
  new URL('../../seller/test/x402.test.ts', import.meta.url),
  'utf8',
);

describe('consultas da compra com teto', () => {
  it.each([
    ['bilheteria', buildUrlDaBilheteria, 30_000n],
    ['mobilidade', buildUrlDaMobilidade, 20_000n],
  ] as const)('monta a consulta da %s numa rota paga do seller', (id, build, valor) => {
    expect(getPrecoDaRota(build(SELLER), SELLER)).toEqual({ id, valor });
  });

  it('usa as mesmas consultas que o seller testa como pedido válido, cobrado com 402', () => {
    for (const url of [buildUrlDaBilheteria(SELLER), buildUrlDaMobilidade(SELLER)]) {
      const caminho = `${url.pathname}${decodeURIComponent(url.search)}`;
      expect(TESTE_DO_SELLER).toContain(`'${caminho}'`);
    }
  });
});
