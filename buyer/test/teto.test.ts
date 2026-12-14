import { describe, expect, it } from 'vitest';
import { TETO_MAXIMO, TETO_PADRAO, formatUsdc, parseTeto } from '../src/teto.js';

describe('parseTeto', () => {
  it.each([
    ['0', 0n],
    ['0,05', 50_000n],
    ['0.05', 50_000n],
    ['0,03', 30_000n],
    ['1', 1_000_000n],
    ['1,00', 1_000_000n],
    ['1.000000', 1_000_000n],
    ['0,000001', 1n],
    [' 0,5 ', 500_000n],
    ['00,05', 50_000n],
    ['0,500', 500_000n],
    ['0.000', 0n],
    ['1,0', 1_000_000n],
    ['1,0000', 1_000_000n],
  ])('aceita %j', (texto, unidades) => {
    expect(parseTeto(texto)).toEqual({ ok: true, unidades });
  });

  it.each([
    '',
    ' ',
    '-0,05',
    '+0,05',
    '0,0000001',
    '1e-2',
    '1.000,00',
    '0,05,0',
    ',05',
    '0,',
    'abc',
    '0x10',
    '٠٫٠٥',
    '1.000',
    '1,000',
    '01.000',
    `0,${'0'.repeat(20)}1`,
  ])('recusa o formato %j', (texto) => {
    const resultado = parseTeto(texto);
    expect(resultado.ok).toBe(false);
    expect(!resultado.ok && resultado.erro).toMatch(/^Teto inválido/);
  });

  it.each(['1,000001', '1,01', '2', '5', '50000', '9999999'])(
    'recusa %j por passar de 1,00',
    (texto) => {
      expect(parseTeto(texto)).toEqual({
        ok: false,
        erro: 'Teto acima do máximo de 1,00 USDC por tarefa (ADR 0001).',
      });
    },
  );

  it('recusa uma entrada longa sem converter', () => {
    expect(parseTeto('9'.repeat(1_000_000)).ok).toBe(false);
  });

  it('tem padrão 0,05 e máximo 1,00', () => {
    expect(TETO_PADRAO).toBe(50_000n);
    expect(TETO_MAXIMO).toBe(1_000_000n);
  });
});

describe('formatUsdc', () => {
  it.each([
    [0n, '0,00'],
    [50_000n, '0,05'],
    [30_000n, '0,03'],
    [1_000_000n, '1,00'],
    [1n, '0,000001'],
    [123_400n, '0,1234'],
    [-1n, '-0,000001'],
    [-50_000n, '-0,05'],
  ])('formata %s unidades como %s', (unidades, texto) => {
    expect(formatUsdc(unidades)).toBe(texto);
  });
});
