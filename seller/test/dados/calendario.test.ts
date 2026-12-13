import { describe, expect, it } from 'vitest';
import {
  addDias,
  isDataExistente,
  getDataLocal,
  getDeslocamentoLocal,
  getHorarioLocal,
  getInstanteLocal,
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

  it('dá o horário local de Florianópolis em 24h', () => {
    expect(getHorarioLocal(new Date('2026-12-12T03:00:00Z'))).toBe('00:00');
    expect(getHorarioLocal(new Date('2026-12-12T17:05:00Z'))).toBe('14:05');
  });

  it('soma e subtrai dias atravessando mês e ano', () => {
    expect(addDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDias('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dá o deslocamento de Florianópolis em relação a UTC', () => {
    expect(getDeslocamentoLocal(new Date('2026-12-12T15:00:00Z'))).toBe('-03:00');
    expect(getDeslocamentoLocal(new Date('2026-06-12T15:00:00Z'))).toBe('-03:00');
  });

  it('reconhece só datas que existem no calendário', () => {
    expect(isDataExistente('2028-02-29')).toBe(true);
    expect(isDataExistente('2026-02-29')).toBe(false);
    expect(isDataExistente('2026-13-01')).toBe(false);
    expect(isDataExistente('2026-04-31')).toBe(false);
  });

  it('dá o instante local com segundos e deslocamento', () => {
    expect(getInstanteLocal(new Date('2026-12-13T02:59:07Z'))).toBe('2026-12-12T23:59:07-03:00');
  });
});
