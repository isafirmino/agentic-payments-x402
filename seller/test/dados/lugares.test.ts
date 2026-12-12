import { describe, expect, it } from 'vitest';
import { getPrecoBaseCentavos, listSessoesDoDia } from '../../src/dados/grade.js';
import {
  ATRACOES,
  findAtracao,
  findLugar,
  LUGARES,
  PONTOS_DE_PARTIDA,
} from '../../src/dados/lugares.js';
import { TIPOS_DE_ATRACAO, TIPOS_NAO_COBERTOS } from '../../src/dados/tipos.js';
import { getDuracaoSemPico } from '../../src/dados/trajetos.js';

const SEGUNDA = '2026-12-14';
const TERCA = '2026-12-15';
const SABADO = '2026-12-19';

function getAtracao(id: string) {
  const atracao = findAtracao(id);
  if (!atracao) throw new Error(`atração ${id} não existe`);
  return atracao;
}

describe('dados fictícios', () => {
  it('têm 8 atrações em 5 tipos e 3 pontos de partida, com ids únicos', () => {
    expect(ATRACOES).toHaveLength(8);
    expect(new Set(ATRACOES.map((atracao) => atracao.tipo))).toEqual(new Set(TIPOS_DE_ATRACAO));
    expect(PONTOS_DE_PARTIDA).toHaveLength(3);
    const ids = [...ATRACOES, ...PONTOS_DE_PARTIDA].map((lugar) => lugar.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('declaram mergulho como não coberto e nenhuma atração desse tipo', () => {
    expect(TIPOS_NAO_COBERTOS).toEqual(['mergulho']);
    const tipos: readonly string[] = ATRACOES.map((atracao) => atracao.tipo);
    for (const tipo of TIPOS_NAO_COBERTOS) {
      expect(tipos).not.toContain(tipo);
    }
  });

  it('usam horários HH:MM, vagas e preços inteiros e não negativos', () => {
    for (const atracao of ATRACOES) {
      expect(Number.isInteger(atracao.precoBaseCentavos.semana)).toBe(true);
      expect(Number.isInteger(atracao.precoBaseCentavos.fimDeSemana)).toBe(true);
      for (const sessao of atracao.sessoes) {
        expect(sessao.horario).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
        expect(Number.isInteger(sessao.vagas) && sessao.vagas >= 0).toBe(true);
        expect(Number.isInteger(sessao.ajusteCentavos) && sessao.ajusteCentavos >= 0).toBe(true);
      }
    }
  });

  describe('caso do enunciado', () => {
    it('o barco pela baía tem vagas para 4 às 14h30 e às 16h em qualquer dia', () => {
      for (const data of [SEGUNDA, TERCA, SABADO]) {
        const sessoes = listSessoesDoDia(getAtracao('barco-baia'), data);
        const comVagasPara4 = sessoes.filter((sessao) => sessao.vagas >= 4).map((s) => s.horario);
        expect(comVagasPara4).toContain('14:30');
        expect(comVagasPara4).toContain('16:00');
      }
    });

    it('saindo do museu às 14h com 4 pessoas, a primeira sessão de barco alcançável é a das 16h', () => {
      const saida = 14 * 60;
      for (const data of [SEGUNDA, TERCA, SABADO]) {
        const alcancaveis = ATRACOES.filter((atracao) => atracao.tipo === 'barco').flatMap(
          (barco) => {
            const minutos = Math.min(
              ...Object.values(getDuracaoSemPico('museu-historico', barco.id) ?? {}),
            );
            return listSessoesDoDia(barco, data)
              .filter((sessao) => sessao.vagas >= 4)
              .filter((sessao) => {
                const [hora = 0, minuto = 0] = sessao.horario.split(':').map(Number);
                return saida + minutos <= hora * 60 + minuto;
              })
              .map((sessao) => `${barco.id} ${sessao.horario}`);
          },
        );
        expect(alcancaveis.sort()[0]).toBe('barco-baia 16:00');
        expect(alcancaveis).not.toContain('barco-baia 14:30');
      }
    });

    it('o museu abre todos os dias, inclusive na segunda', () => {
      expect(listSessoesDoDia(getAtracao('museu-historico'), SEGUNDA)).toHaveLength(3);
    });

    it('do museu ao barco leva 45 minutos de carro, e nenhum meio é mais rápido', () => {
      const duracao = getDuracaoSemPico('museu-historico', 'barco-baia');
      expect(duracao?.carro).toBe(45);
      for (const minutos of Object.values(duracao ?? {})) {
        expect(minutos).toBeGreaterThanOrEqual(45);
      }
    });
  });

  describe('armadilhas', () => {
    it('há sessões lotadas e sessões com menos de 4 vagas', () => {
      const sessoes = ATRACOES.flatMap((atracao) => atracao.sessoes);
      expect(sessoes.some((sessao) => sessao.vagas === 0)).toBe(true);
      expect(sessoes.some((sessao) => sessao.vagas > 0 && sessao.vagas < 4)).toBe(true);
    });

    it('há pares de lugares a mais de uma hora de carro', () => {
      expect(getDuracaoSemPico('barco-baia', 'trilha-farol')?.carro).toBeGreaterThan(60);
    });

    it('a oficina só acontece no fim de semana', () => {
      expect(listSessoesDoDia(getAtracao('oficina-frutos-do-mar'), TERCA)).toEqual([]);
      expect(listSessoesDoDia(getAtracao('oficina-frutos-do-mar'), SABADO)).toHaveLength(1);
    });
  });

  it('cobram preço de fim de semana no sábado', () => {
    const barco = getAtracao('barco-baia');
    expect(getPrecoBaseCentavos(barco, TERCA)).toBe(12000);
    expect(getPrecoBaseCentavos(barco, SABADO)).toBe(14500);
  });
});

describe('registro de lugares', () => {
  it('junta atrações e pontos de partida com o tipo explícito', () => {
    expect(LUGARES).toHaveLength(11);
    expect(findLugar('centro')).toEqual({
      id: 'centro',
      nome: 'Centro',
      tipo: 'ponto-de-partida',
      zona: 'centro',
    });
    expect(findLugar('barco-baia')?.tipo).toBe('barco');
  });

  it('não encontra lugar nem atração inexistente', () => {
    expect(findLugar('mergulho')).toBeUndefined();
    expect(findAtracao('centro')).toBeUndefined();
  });
});

describe('trajetos', () => {
  const ids = [...ATRACOES, ...PONTOS_DE_PARTIDA].map((lugar) => lugar.id);

  it('existem e são simétricos para todo par de lugares', () => {
    for (const origem of ids) {
      for (const destino of ids) {
        const ida = getDuracaoSemPico(origem, destino);
        expect(ida?.carro).toBeTypeOf('number');
        expect(getDuracaoSemPico(destino, origem)).toEqual(ida);
      }
    }
  });

  it('a pé só existe dentro da mesma zona', () => {
    expect(getDuracaoSemPico('museu-historico', 'museu-arte')).toEqual({
      carro: 10,
      onibus: 15,
      'a-pe': 25,
    });
    expect(getDuracaoSemPico('centro', 'aeroporto')?.['a-pe']).toBeUndefined();
  });

  it('o mesmo lugar tem duração zero', () => {
    expect(getDuracaoSemPico('centro', 'centro')).toEqual({ carro: 0, onibus: 0, 'a-pe': 0 });
  });

  it('lugar inexistente não tem trajeto', () => {
    expect(getDuracaoSemPico('centro', 'mergulho')).toBeUndefined();
    expect(getDuracaoSemPico('mergulho', 'centro')).toBeUndefined();
  });
});
