import { describe, expect, it } from 'vitest';
import {
  esquemaAgenda,
  esquemaBilheteria,
  esquemaMobilidade,
  formatIssues,
  readQuery,
  toJsonSchema,
} from '../src/parametros.js';
import type { Esquema } from '../src/parametros.js';

interface Regra {
  required?: string[];
  not?: Regra;
  anyOf?: Regra[];
}

function isAceitoPelaRegra(regra: Regra, consulta: Record<string, string>): boolean {
  const temObrigatorios = (regra.required ?? []).every((nome) => nome in consulta);
  const passaNot = regra.not === undefined || !isAceitoPelaRegra(regra.not, consulta);
  const passaAnyOf =
    regra.anyOf === undefined || regra.anyOf.some((opcao) => isAceitoPelaRegra(opcao, consulta));
  return temObrigatorios && passaNot && passaAnyOf;
}

function isAceitoPeloJsonSchema(esquema: Esquema, consulta: Record<string, string>): boolean {
  const json = toJsonSchema(esquema) as { oneOf?: Regra[] } & Regra;
  const opcoes = json.oneOf;
  if (opcoes === undefined) {
    return isAceitoPelaRegra(json, consulta);
  }
  return opcoes.filter((opcao) => isAceitoPelaRegra(opcao, consulta)).length === 1;
}

function getMensagem(esquema: Esquema, consulta: Record<string, string>): string {
  const resultado = esquema.safeParse(consulta);
  return resultado.success ? '' : formatIssues(resultado.error.issues);
}

describe('esquemaAgenda', () => {
  const combinacoes: [Record<string, string>, boolean][] = [
    [{ data: '2026-12-12' }, true],
    [{ de: '2026-12-12', ate: '2026-12-13' }, true],
    [{ data: '2026-12-12', tipo: 'barco' }, true],
    [{}, false],
    [{ tipo: 'barco' }, false],
    [{ de: '2026-12-12' }, false],
    [{ ate: '2026-12-12' }, false],
    [{ data: '2026-12-12', de: '2026-12-12' }, false],
    [{ data: '2026-12-12', de: '2026-12-12', ate: '2026-12-13' }, false],
  ];

  it.each(combinacoes)('aceita data ou de/ate: %j → %s', (consulta, aceito) => {
    expect(esquemaAgenda.safeParse(consulta).success).toBe(aceito);
  });

  it.each(combinacoes)('publica a mesma regra no JSON Schema: %j → %s', (consulta, aceito) => {
    expect(isAceitoPeloJsonSchema(esquemaAgenda, consulta)).toBe(aceito);
  });

  it('explica a regra quando falta a data', () => {
    expect(getMensagem(esquemaAgenda, {})).toBe('Informe data ou o intervalo de e ate.');
  });

  it('recusa data fora do formato', () => {
    expect(getMensagem(esquemaAgenda, { data: '12/12/2026' })).toBe(
      'data deve ser uma data AAAA-MM-DD.',
    );
  });

  it('recusa tipo desconhecido', () => {
    expect(getMensagem(esquemaAgenda, { data: '2026-12-12', tipo: 'show' })).toContain(
      'tipo deve ser um de: barco, museu',
    );
  });

  it('recusa parâmetro desconhecido', () => {
    expect(getMensagem(esquemaAgenda, { data: '2026-12-12', cidade: 'floripa' })).toBe(
      'Parâmetro desconhecido: cidade.',
    );
  });
});

describe('esquemaBilheteria', () => {
  const combinacoes: [Record<string, string>, boolean][] = [
    [{ atracao: 'barco-baia' }, true],
    [{ tipo: 'barco', pessoas: '4' }, true],
    [{}, true],
    [{ pessoas: '4' }, true],
    [{ atracao: 'barco-baia', tipo: 'barco' }, false],
  ];

  it.each(combinacoes)('aceita atracao, tipo ou nenhum dos dois: %j → %s', (consulta, aceito) => {
    expect(esquemaBilheteria.safeParse(consulta).success).toBe(aceito);
  });

  it.each(combinacoes)('publica a mesma regra no JSON Schema: %j → %s', (consulta, aceito) => {
    expect(isAceitoPeloJsonSchema(esquemaBilheteria, consulta)).toBe(aceito);
  });

  it.each(['0', '-1', '2.5', 'quatro', '1000'])('recusa pessoas = %s', (pessoas) => {
    expect(getMensagem(esquemaBilheteria, { atracao: 'barco-baia', pessoas })).toBe(
      'pessoas deve ser um inteiro de 1 a 999.',
    );
  });
});

describe('esquemaMobilidade', () => {
  const valida = { origem: 'museu-historico', destino: 'barco-baia', saida: '14:00' };

  it('aceita origem, destino, saída e meio opcional', () => {
    expect(esquemaMobilidade.safeParse(valida).success).toBe(true);
    expect(esquemaMobilidade.safeParse({ ...valida, meio: 'a-pe' }).success).toBe(true);
  });

  it('exige origem, destino e saída', () => {
    expect(getMensagem(esquemaMobilidade, {})).toBe(
      'origem é obrigatória. destino é obrigatório. saida deve ser um horário HH:MM.',
    );
  });

  it.each(['24:00', '9:00', '14:60', '14h'])('recusa saída = %s', (saida) => {
    expect(getMensagem(esquemaMobilidade, { ...valida, saida })).toBe(
      'saida deve ser um horário HH:MM.',
    );
  });

  it('recusa meio desconhecido', () => {
    expect(getMensagem(esquemaMobilidade, { ...valida, meio: 'barco' })).toBe(
      'meio deve ser um de: carro, onibus, a-pe.',
    );
  });
});

describe('readQuery', () => {
  it('devolve um valor por parâmetro', () => {
    expect(readQuery({ data: ['2026-12-12'], tipo: ['barco'] })).toEqual({
      ok: true,
      query: { data: '2026-12-12', tipo: 'barco' },
    });
  });

  it('recusa parâmetros repetidos, mesmo com o mesmo valor', () => {
    expect(readQuery({ data: ['a', 'a'], tipo: ['barco', 'museu'], de: ['x'] })).toEqual({
      ok: false,
      mensagem: 'Parâmetro repetido: data, tipo.',
    });
  });
});
