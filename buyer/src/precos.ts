export type IdOferta = 'agenda' | 'bilheteria' | 'mobilidade';

export interface RotaPaga {
  caminho: string;
  valor: bigint;
}

export interface PrecoDaRota {
  id: IdOferta;
  valor: bigint;
}

export const ROTAS_PAGAS: Readonly<Record<IdOferta, Readonly<RotaPaga>>> = Object.freeze({
  agenda: Object.freeze({ caminho: '/agenda/cotacoes', valor: 10_000n }),
  bilheteria: Object.freeze({ caminho: '/bilheteria/cotacoes', valor: 30_000n }),
  mobilidade: Object.freeze({ caminho: '/mobilidade/tempo-de-trajeto', valor: 20_000n }),
});

export function getPrecoDaRota(entrada: string | URL, sellerUrl: string): PrecoDaRota | undefined {
  let url: URL;
  let origem: string;
  try {
    url = new URL(entrada);
    origem = new URL(sellerUrl).origin;
  } catch {
    return undefined;
  }
  if (url.origin !== origem) {
    return undefined;
  }
  for (const [id, rota] of Object.entries(ROTAS_PAGAS) as [IdOferta, RotaPaga][]) {
    if (rota.caminho === url.pathname) {
      return { id, valor: rota.valor };
    }
  }
  return undefined;
}
