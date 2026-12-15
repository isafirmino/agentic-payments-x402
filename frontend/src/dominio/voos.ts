export interface Aeroporto {
  readonly codigo: string;
  readonly cidade: string;
  readonly latitude: number;
  readonly longitude: number;
}

export interface Voo {
  readonly numero: string;
  readonly saida: string;
  readonly chegada: string;
  readonly duracao: string;
  readonly precoCentavos: number;
}

export interface BuscaDeVoos {
  readonly origem: string;
  readonly destino: string;
  readonly ida: string;
  readonly volta: string;
}

export type ResultadoDaBusca =
  { ok: true; ida: readonly Voo[]; volta: readonly Voo[] } | { ok: false; erro: string };

export const AEROPORTOS: readonly Aeroporto[] = [
  { codigo: 'GRU', cidade: 'São Paulo', latitude: -23.4, longitude: -46.5 },
  { codigo: 'FLN', cidade: 'Florianópolis', latitude: -27.7, longitude: -48.5 },
  { codigo: 'GIG', cidade: 'Rio de Janeiro', latitude: -22.8, longitude: -43.2 },
  { codigo: 'CNF', cidade: 'Belo Horizonte', latitude: -19.6, longitude: -44 },
  { codigo: 'BSB', cidade: 'Brasília', latitude: -15.9, longitude: -47.9 },
  { codigo: 'CWB', cidade: 'Curitiba', latitude: -25.5, longitude: -49.2 },
  { codigo: 'SSA', cidade: 'Salvador', latitude: -12.9, longitude: -38.3 },
  { codigo: 'REC', cidade: 'Recife', latitude: -8.1, longitude: -34.9 },
];

const SAIDAS_EM_MINUTOS = [6 * 60 + 20, 11 * 60 + 45, 18 * 60 + 10];
const RAIO_DA_TERRA_KM = 6371;

function getDistanciaKm(de: Aeroporto, ate: Aeroporto): number {
  const rad = (graus: number) => (graus * Math.PI) / 180;
  const a =
    Math.sin(rad(ate.latitude - de.latitude) / 2) ** 2 +
    Math.cos(rad(de.latitude)) *
      Math.cos(rad(ate.latitude)) *
      Math.sin(rad(ate.longitude - de.longitude) / 2) ** 2;
  return 2 * RAIO_DA_TERRA_KM * Math.asin(Math.sqrt(a));
}

function formatHora(minutos: number): string {
  const hora = String(Math.floor(minutos / 60) % 24).padStart(2, '0');
  return `${hora}:${String(minutos % 60).padStart(2, '0')}`;
}

function getVariacao(texto: string): number {
  return Array.from(texto).reduce((soma, letra) => (soma * 31 + letra.charCodeAt(0)) % 997, 7);
}

function buildVoos(de: Aeroporto, ate: Aeroporto, data: string): Voo[] {
  const distancia = getDistanciaKm(de, ate);
  const duracao = 5 * Math.round((35 + distancia / 12) / 5);
  return SAIDAS_EM_MINUTOS.map((partida, indice) => {
    const variacao = getVariacao(`${de.codigo}${ate.codigo}${String(indice * 7)}${data}`);
    const saida = partida + (variacao % 10) * 5;
    return {
      numero: `AS ${String(100 + variacao)}`,
      saida: formatHora(saida),
      chegada: formatHora(saida + duracao),
      duracao: `${String(Math.floor(duracao / 60))}h${String(duracao % 60).padStart(2, '0')}`,
      precoCentavos: 100 * Math.round(140 + distancia * 0.28 + variacao / 4) + 90,
    };
  });
}

export function searchVoos(busca: BuscaDeVoos, hoje: string): ResultadoDaBusca {
  const de = AEROPORTOS.find(({ codigo }) => codigo === busca.origem);
  const ate = AEROPORTOS.find(({ codigo }) => codigo === busca.destino);
  if (de === undefined || ate === undefined || de === ate) {
    return { ok: false, erro: 'Escolha uma origem e um destino diferentes.' };
  }
  if (busca.ida === '' || busca.ida < hoje) {
    return { ok: false, erro: 'Escolha uma data de ida a partir de hoje.' };
  }
  if (busca.volta !== '' && busca.volta < busca.ida) {
    return { ok: false, erro: 'A volta precisa ser no mesmo dia da ida ou depois.' };
  }
  return {
    ok: true,
    ida: buildVoos(de, ate, busca.ida),
    volta: busca.volta === '' ? [] : buildVoos(ate, de, busca.volta),
  };
}
