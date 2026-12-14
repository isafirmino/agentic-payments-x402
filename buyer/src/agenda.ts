import { ROTAS_PAGAS } from './precos.js';

export const ROTA_DA_AGENDA = ROTAS_PAGAS.agenda.caminho;
export const FUSO_DO_DESTINO = 'America/Sao_Paulo';

export function getDataNoDestino(agora: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_DO_DESTINO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

export function buildUrlDaAgenda(sellerUrl: string, agora: Date): URL {
  const url = new URL(ROTA_DA_AGENDA, sellerUrl);
  url.searchParams.set('data', getDataNoDestino(agora));
  return url;
}
