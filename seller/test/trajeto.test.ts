import { describe, expect, it } from 'vitest';
import { calculateDuracao, isPico, listTrajetos } from '../src/trajeto.js';

describe('isPico', () => {
  it.each([
    ['16:59', false],
    ['17:00', true],
    ['18:59', true],
    ['19:00', false],
    ['00:00', false],
  ])('%s → %s', (saida, pico) => {
    expect(isPico(saida)).toBe(pico);
  });
});

describe('calculateDuracao', () => {
  it('acrescenta 50% a carro e ônibus no pico, arredondando meio minuto para cima', () => {
    expect(calculateDuracao(45, 'carro', '17:30')).toBe(68);
    expect(calculateDuracao(68, 'onibus', '18:00')).toBe(102);
    expect(calculateDuracao(15, 'onibus', '17:00')).toBe(23);
  });

  it('não acrescenta fora do pico', () => {
    expect(calculateDuracao(45, 'carro', '14:00')).toBe(45);
    expect(calculateDuracao(45, 'carro', '19:00')).toBe(45);
  });

  it('não acrescenta pico para quem vai a pé', () => {
    expect(calculateDuracao(25, 'a-pe', '17:30')).toBe(25);
  });
});

describe('listTrajetos', () => {
  it('garante o caso do enunciado: museu ao barco às 14h leva 45 min de carro', () => {
    expect(listTrajetos('museu-historico', 'barco-baia', '14:00')).toEqual([
      { meio: 'carro', duracaoMinutos: 45, chegada: '14:45', chegadaNoDiaSeguinte: false },
      { meio: 'onibus', duracaoMinutos: 68, chegada: '15:08', chegadaNoDiaSeguinte: false },
    ]);
  });

  it('inclui a pé só na mesma zona, sem acréscimo de pico', () => {
    expect(listTrajetos('museu-historico', 'museu-arte', '17:30')).toEqual([
      { meio: 'carro', duracaoMinutos: 15, chegada: '17:45', chegadaNoDiaSeguinte: false },
      { meio: 'onibus', duracaoMinutos: 23, chegada: '17:53', chegadaNoDiaSeguinte: false },
      { meio: 'a-pe', duracaoMinutos: 25, chegada: '17:55', chegadaNoDiaSeguinte: false },
    ]);
  });

  it('filtra pelo meio e devolve lista vazia quando o meio não serve', () => {
    expect(listTrajetos('museu-historico', 'barco-baia', '14:00', 'carro')).toHaveLength(1);
    expect(listTrajetos('museu-historico', 'barco-baia', '14:00', 'a-pe')).toEqual([]);
  });

  it('marca a chegada depois da meia-noite', () => {
    expect(listTrajetos('aeroporto', 'barco-baia', '23:30', 'carro')).toEqual([
      { meio: 'carro', duracaoMinutos: 70, chegada: '00:40', chegadaNoDiaSeguinte: true },
    ]);
  });

  it('dá zero minutos para o mesmo lugar', () => {
    expect(listTrajetos('centro', 'centro', '17:30')?.map((t) => t.duracaoMinutos)).toEqual([
      0, 0, 0,
    ]);
  });

  it('não conhece lugar inexistente', () => {
    expect(listTrajetos('lua', 'centro', '10:00')).toBeUndefined();
  });
});
