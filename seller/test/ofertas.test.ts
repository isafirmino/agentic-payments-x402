import { describe, expect, it } from 'vitest';
import { ATIVO, OFERTAS, REDE, formatUsdc, toPrecoX402 } from '../src/ofertas.js';

describe('ofertas', () => {
  it('fixa rede, ativo e preços das três rotas pagas', () => {
    expect(REDE).toBe('eip155:84532');
    expect(ATIVO).toEqual({
      simbolo: 'USDC',
      endereco: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
      casasDecimais: 6,
    });
    expect(Object.values(OFERTAS).map((oferta) => [oferta.rota, oferta.precoUnidades])).toEqual([
      ['/agenda/cotacoes', 10_000],
      ['/bilheteria/cotacoes', 30_000],
      ['/mobilidade/tempo-de-trajeto', 20_000],
    ]);
  });

  it('usa preços inteiros e positivos em unidades de USDC', () => {
    for (const oferta of Object.values(OFERTAS)) {
      expect(Number.isSafeInteger(oferta.precoUnidades)).toBe(true);
      expect(oferta.precoUnidades).toBeGreaterThan(0);
    }
  });

  it('deriva o preço do x402 do mesmo valor inteiro', () => {
    expect(toPrecoX402(OFERTAS.agenda)).toBe('$0.01');
    expect(toPrecoX402(OFERTAS.bilheteria)).toBe('$0.03');
    expect(toPrecoX402(OFERTAS.mobilidade)).toBe('$0.02');
  });

  it('formata unidades de USDC sem ponto flutuante', () => {
    expect(formatUsdc(0)).toBe('0.00');
    expect(formatUsdc(1)).toBe('0.000001');
    expect(formatUsdc(10_000)).toBe('0.01');
    expect(formatUsdc(1_500_000)).toBe('1.50');
    expect(formatUsdc(1_000_000)).toBe('1.00');
    expect(formatUsdc(12_345_678)).toBe('12.345678');
  });

  it('recusa valor negativo, fracionário ou não numérico', () => {
    expect(() => formatUsdc(-1)).toThrow('inválido');
    expect(() => formatUsdc(0.5)).toThrow('inválido');
    expect(() => formatUsdc(Number.NaN)).toThrow('inválido');
    expect(() => formatUsdc(2 ** 53)).toThrow('inválido');
  });
});
