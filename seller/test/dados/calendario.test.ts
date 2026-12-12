import { describe, expect, it } from 'vitest';
import {
  getDataLocal,
  getDiaDaSemana,
  isFimDeSemana,
  listDatasCobertas,
} from '../../src/dados/calendario.js';

describe('calendário', () => {
  it('usa a data de São Paulo, não a de UTC', () => {
    expect(getDataLocal(new Date('2026-12-13T02:00:00Z'))).toBe('2026-12-12');
    expect(getDataLocal(new Date('2026-12-13T03:00:00Z'))).toBe('2026-12-13');
  });

  it('cobre 14 dias a partir de hoje, atravessando a virada do ano', () => {
    const datas = listDatasCobertas(new Date('2026-12-25T12:00:00Z'));
    expect(datas).toHaveLength(14);
    expect(datas[0]).toBe('2026-12-25');
    expect(datas[6]).toBe('2026-12-31');
    expect(datas[7]).toBe('2027-01-01');
    expect(datas[13]).toBe('2027-01-07');
  });

  it('calcula o dia da semana e o fim de semana', () => {
    expect(getDiaDaSemana('2026-12-14')).toBe(1);
    expect(isFimDeSemana('2026-12-12')).toBe(true);
    expect(isFimDeSemana('2026-12-13')).toBe(true);
    expect(isFimDeSemana('2026-12-14')).toBe(false);
  });
});
