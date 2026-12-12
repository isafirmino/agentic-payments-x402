import type { DiaDaSemana } from './tipos.js';

export const FUSO = 'America/Sao_Paulo';
export const DIAS_DE_COBERTURA = 14;

const formatoData = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getDataLocal(instante: Date): string {
  return formatoData.format(instante);
}

function addDias(dataIso: string, dias: number): string {
  const data = new Date(`${dataIso}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

export function listDatasCobertas(agora: Date): string[] {
  const hoje = getDataLocal(agora);
  return Array.from({ length: DIAS_DE_COBERTURA }, (_valor, indice) => addDias(hoje, indice));
}

export function getDiaDaSemana(dataIso: string): DiaDaSemana {
  return new Date(`${dataIso}T00:00:00Z`).getUTCDay() as DiaDaSemana;
}

export function isFimDeSemana(dataIso: string): boolean {
  const dia = getDiaDaSemana(dataIso);
  return dia === 0 || dia === 6;
}
