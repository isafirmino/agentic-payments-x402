export const TIPOS_DE_ATRACAO = [
  'barco',
  'museu',
  'trilha',
  'city-tour',
  'oficina-gastronomica',
] as const;
export type TipoAtracao = (typeof TIPOS_DE_ATRACAO)[number];

export const TIPOS_NAO_COBERTOS = ['mergulho'] as const;

export const MEIOS = ['carro', 'onibus', 'a-pe'] as const;
export type Meio = (typeof MEIOS)[number];

export type Zona = 'centro' | 'norte' | 'leste' | 'sul';

export type DiaDaSemana = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface Sessao {
  horario: string;
  vagas: number;
  ajusteCentavos: number;
  dias: readonly DiaDaSemana[];
}

export interface Atracao {
  id: string;
  nome: string;
  tipo: TipoAtracao;
  zona: Zona;
  precoBaseCentavos: { semana: number; fimDeSemana: number };
  sessoes: readonly Sessao[];
}

export interface PontoDePartida {
  id: string;
  nome: string;
  zona: Zona;
}

export type TipoLugar = TipoAtracao | 'ponto-de-partida';

export interface Lugar {
  id: string;
  nome: string;
  tipo: TipoLugar;
  zona: Zona;
}

export type DuracaoPorMeio = Partial<Record<Meio, number>>;
