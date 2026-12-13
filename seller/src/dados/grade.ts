import { getDiaDaSemana, isFimDeSemana } from './calendario.js';
import type { Atracao, Sessao } from './tipos.js';

export function listSessoesDoDia(atracao: Atracao, dataIso: string): Sessao[] {
  const dia = getDiaDaSemana(dataIso);
  return atracao.sessoes.filter((sessao) => sessao.dias.includes(dia));
}

export function getPrecoBaseCentavos(atracao: Atracao, dataIso: string): number {
  return isFimDeSemana(dataIso)
    ? atracao.precoBaseCentavos.fimDeSemana
    : atracao.precoBaseCentavos.semana;
}
