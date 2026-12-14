import { describe, expect, it } from 'vitest';
import { ROTAS_PAGAS, getPrecoDaRota } from '../src/precos.js';

const SELLER = 'http://localhost:3000';

describe('getPrecoDaRota', () => {
  it.each([
    ['http://localhost:3000/agenda/cotacoes?data=2026-12-14', 'agenda', 10_000n],
    ['http://localhost:3000/bilheteria/cotacoes?tipo=barco&pessoas=4', 'bilheteria', 30_000n],
    ['http://localhost:3000/mobilidade/tempo-de-trajeto', 'mobilidade', 20_000n],
    [new URL('http://localhost:3000/agenda/cotacoes'), 'agenda', 10_000n],
    ['http://localhost:3000/x/../agenda/cotacoes', 'agenda', 10_000n],
    ['http://localhost:3000/agenda/./cotacoes#fragmento', 'agenda', 10_000n],
  ])('dá o preço de %s', (entrada, id, valor) => {
    expect(getPrecoDaRota(entrada, SELLER)).toEqual({ id, valor });
  });

  it.each([
    'http://localhost:3000/agenda/cotacoes/',
    'http://localhost:3000/Agenda/cotacoes',
    'http://localhost:3000/agenda',
    'http://localhost:3000/agenda/cotacoes/extra',
    'http://localhost:3000/agenda%2Fcotacoes',
    'http://localhost:3000/agenda/cotacoes%00',
    'http://localhost:3000/agenda/cotac%6Fes',
    'http://localhost:3000/catalogo',
    'http://localhost:3000/',
    'http://localhost:3000/toString',
    'http://localhost:3000/__proto__',
    'https://atacante.exemplo/bilheteria/cotacoes',
    'http://localhost:3001/agenda/cotacoes',
    'https://localhost:3000/agenda/cotacoes',
    '/agenda/cotacoes',
    'não é url',
  ])('não dá preço para %s', (entrada) => {
    expect(getPrecoDaRota(entrada, SELLER)).toBeUndefined();
  });

  it('não dá preço com um seller configurado inválido', () => {
    expect(getPrecoDaRota('http://localhost:3000/agenda/cotacoes', 'seller')).toBeUndefined();
  });

  it('não pode ser alterada em tempo de execução', () => {
    expect(Object.isFrozen(ROTAS_PAGAS)).toBe(true);
    expect(Object.isFrozen(ROTAS_PAGAS.bilheteria)).toBe(true);
  });
});
