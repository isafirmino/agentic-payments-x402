import { describe, expect, it } from 'vitest';
import { calculatePrecoFinal } from '../src/preco.js';

describe('calculatePrecoFinal', () => {
  it('soma base, taxa de serviço de 10% e ajuste da sessão', () => {
    expect(calculatePrecoFinal(14_500, 3_000)).toEqual({
      precoBaseCentavos: 14_500,
      taxaDeServicoCentavos: 1_450,
      ajusteCentavos: 3_000,
      precoFinalCentavos: 18_950,
    });
  });

  it('arredonda a taxa ao centavo mais próximo, meio centavo para cima', () => {
    expect(calculatePrecoFinal(12_345, 0).taxaDeServicoCentavos).toBe(1_235);
    expect(calculatePrecoFinal(12_344, 0).taxaDeServicoCentavos).toBe(1_234);
    expect(calculatePrecoFinal(5, 0).taxaDeServicoCentavos).toBe(1);
    expect(calculatePrecoFinal(4, 0).taxaDeServicoCentavos).toBe(0);
  });

  it('aceita preço zero', () => {
    expect(calculatePrecoFinal(0, 0).precoFinalCentavos).toBe(0);
  });

  it.each([
    [-1, 0],
    [100.5, 0],
    [100, -1],
    [Number.NaN, 0],
  ])('recusa valores inválidos (%s, %s)', (base, ajuste) => {
    expect(() => calculatePrecoFinal(base, ajuste)).toThrow('Valor em centavos inválido');
  });
});
