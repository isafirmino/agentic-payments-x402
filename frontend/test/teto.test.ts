import { describe, expect, it } from 'vitest';
import { formatUsdc, parseTeto } from '../src/dominio/teto.js';

describe('parseTeto e formatUsdc', () => {
  it('interpreta valores válidos em unidades inteiras de 6 casas sem ponto flutuante', () => {
    expect(parseTeto('0')).toEqual({ ok: true, unidades: 0n });
    expect(parseTeto('0,05')).toEqual({ ok: true, unidades: 50_000n });
    expect(parseTeto('0.03')).toEqual({ ok: true, unidades: 30_000n });
    expect(parseTeto('1,00')).toEqual({ ok: true, unidades: 1_000_000n });
    expect(parseTeto('0,000001')).toEqual({ ok: true, unidades: 1n });
  });

  it('recusa vazio, negativo, notação científica, separador solto, milhar ambíguo, > 6 casas e > 1,00', () => {
    expect(parseTeto('   ').ok).toBe(false);
    expect(parseTeto('-0,01').ok).toBe(false);
    expect(parseTeto('1e-2').ok).toBe(false);
    expect(parseTeto('0,').ok).toBe(false);
    expect(parseTeto('1.').ok).toBe(false);
    expect(parseTeto('1,000').ok).toBe(false);
    expect(parseTeto('1.000').ok).toBe(false);
    expect(parseTeto('00000000000000000,05').ok).toBe(false);
    expect(parseTeto('0,0000001').ok).toBe(false);
    const acima = parseTeto('1,01');
    expect(acima.ok).toBe(false);
    if (!acima.ok) {
      expect(acima.erro).toContain('1,00 USDC');
    }
  });

  it('formata valores inteiros em USDC com vírgula', () => {
    expect(formatUsdc(0n)).toBe('0,00');
    expect(formatUsdc(50_000n)).toBe('0,05');
    expect(formatUsdc(1_000_000n)).toBe('1,00');
    expect(formatUsdc(12_345n)).toBe('0,012345');
    expect(formatUsdc(-10_000n)).toBe('-0,01');
  });
});
