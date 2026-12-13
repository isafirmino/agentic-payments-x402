import { getDuracaoSemPico } from './dados/trajetos.js';
import { MEIOS } from './dados/tipos.js';
import type { Meio } from './dados/tipos.js';

export const INICIO_DO_PICO = '17:00';
export const FIM_DO_PICO = '19:00';
export const ACRESCIMO_DE_PICO_PERCENTUAL = 50;
export const MEIOS_AFETADOS_PELO_PICO: readonly Meio[] = ['carro', 'onibus'];

const MINUTOS_POR_DIA = 24 * 60;

export interface Trajeto {
  meio: Meio;
  duracaoMinutos: number;
  chegada: string;
  chegadaNoDiaSeguinte: boolean;
}

export function isPico(saida: string): boolean {
  return saida >= INICIO_DO_PICO && saida < FIM_DO_PICO;
}

function toMinutos(horario: string): number {
  const [horas = 0, minutos = 0] = horario.split(':').map(Number);
  return horas * 60 + minutos;
}

function toHorario(minutosNoDia: number): string {
  const horas = Math.floor(minutosNoDia / 60);
  const minutos = minutosNoDia % 60;
  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}`;
}

function addAcrescimo(minutos: number): number {
  return Math.floor((minutos * (100 + ACRESCIMO_DE_PICO_PERCENTUAL) + 50) / 100);
}

export function calculateDuracao(minutosSemPico: number, meio: Meio, saida: string): number {
  return isPico(saida) && MEIOS_AFETADOS_PELO_PICO.includes(meio)
    ? addAcrescimo(minutosSemPico)
    : minutosSemPico;
}

export function listTrajetos(
  origem: string,
  destino: string,
  saida: string,
  meio?: Meio,
): Trajeto[] | undefined {
  const semPico = getDuracaoSemPico(origem, destino);
  if (semPico === undefined) {
    return undefined;
  }
  const minutosDaSaida = toMinutos(saida);
  return MEIOS.filter((candidato) => meio === undefined || candidato === meio).flatMap(
    (candidato) => {
      const minutos = semPico[candidato];
      if (minutos === undefined) {
        return [];
      }
      const duracaoMinutos = calculateDuracao(minutos, candidato, saida);
      const chegadaEmMinutos = minutosDaSaida + duracaoMinutos;
      return [
        {
          meio: candidato,
          duracaoMinutos,
          chegada: toHorario(chegadaEmMinutos % MINUTOS_POR_DIA),
          chegadaNoDiaSeguinte: chegadaEmMinutos >= MINUTOS_POR_DIA,
        },
      ];
    },
  );
}
