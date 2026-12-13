import type { DiaDaSemana } from './tipos.js';

export const FUSO = 'America/Sao_Paulo';
export const DIAS_DE_COBERTURA = 14;

const formatoData = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const formatoHorario = new Intl.DateTimeFormat('en-GB', {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const formatoDeslocamento = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  timeZoneName: 'longOffset',
});

export function getDeslocamentoLocal(instante: Date): string {
  const nome = formatoDeslocamento
    .formatToParts(instante)
    .find((parte) => parte.type === 'timeZoneName')?.value;
  const deslocamento = (nome ?? 'GMT').replace('GMT', '');
  return deslocamento === '' ? '+00:00' : deslocamento;
}

export function isDataExistente(dataIso: string): boolean {
  const data = new Date(`${dataIso}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === dataIso;
}

const formatoInstante = new Intl.DateTimeFormat('en-GB', {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getInstanteLocal(instante: Date): string {
  return `${getDataLocal(instante)}T${formatoInstante.format(instante)}${getDeslocamentoLocal(instante)}`;
}

export function getHorarioLocal(instante: Date): string {
  return formatoHorario.format(instante);
}

export function getDataLocal(instante: Date): string {
  return formatoData.format(instante);
}

export function addDias(dataIso: string, dias: number): string {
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
