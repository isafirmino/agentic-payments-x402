import { ROTAS_PAGAS } from './precos.js';

export const CONSULTA_DA_BILHETERIA = { tipo: 'barco', pessoas: '4' } as const;
export const CONSULTA_DA_MOBILIDADE = {
  origem: 'museu-historico',
  destino: 'barco-baia',
  saida: '14:00',
} as const;

function buildUrl(caminho: string, sellerUrl: string, consulta: Record<string, string>): URL {
  const url = new URL(caminho, sellerUrl);
  for (const [nome, valor] of Object.entries(consulta)) {
    url.searchParams.set(nome, valor);
  }
  return url;
}

export function buildUrlDaBilheteria(sellerUrl: string): URL {
  return buildUrl(ROTAS_PAGAS.bilheteria.caminho, sellerUrl, CONSULTA_DA_BILHETERIA);
}

export function buildUrlDaMobilidade(sellerUrl: string): URL {
  return buildUrl(ROTAS_PAGAS.mobilidade.caminho, sellerUrl, CONSULTA_DA_MOBILIDADE);
}
