import { TIPOS_DE_ATRACAO } from './dados/tipos.js';
import type { TipoLugar } from './dados/tipos.js';
import { esquemaAgenda, esquemaBilheteria, esquemaMobilidade } from './parametros.js';
import type { Esquema } from './parametros.js';

export const REDE = 'eip155:84532';

export const ATIVO = {
  simbolo: 'USDC',
  endereco: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  casasDecimais: 6,
  nomeEip712: 'USDC',
  versaoEip712: '2',
} as const;

export type IdOferta = 'agenda' | 'bilheteria' | 'mobilidade';

export type Periodo = 'cobertura' | 'hoje' | 'sem-data';

export interface Oferta {
  id: IdOferta;
  metodo: 'GET';
  rota: string;
  precoUnidades: number;
  descricao: string;
  atualizacao: string;
  periodo: Periodo;
  tipos: readonly TipoLugar[];
  parametros: Esquema;
  exemploDeEntrada: Readonly<Record<string, string>>;
}

export const OFERTAS: Readonly<Record<IdOferta, Oferta>> = {
  agenda: {
    id: 'agenda',
    metodo: 'GET',
    rota: '/agenda/cotacoes',
    precoUnidades: 10_000,
    descricao: 'Sessões e preço base por pessoa de cada atração, por data. Não traz vagas.',
    atualizacao: 'diária, às 6h',
    periodo: 'cobertura',
    tipos: TIPOS_DE_ATRACAO,
    parametros: esquemaAgenda,
    exemploDeEntrada: { data: '2026-12-14', tipo: 'barco' },
  },
  bilheteria: {
    id: 'bilheteria',
    metodo: 'GET',
    rota: '/bilheteria/cotacoes',
    precoUnidades: 30_000,
    descricao: 'Sessões de hoje com preço final por pessoa e vagas no momento da consulta.',
    atualizacao: 'tempo real',
    periodo: 'hoje',
    tipos: TIPOS_DE_ATRACAO,
    parametros: esquemaBilheteria,
    exemploDeEntrada: { tipo: 'barco', pessoas: '4' },
  },
  mobilidade: {
    id: 'mobilidade',
    metodo: 'GET',
    rota: '/mobilidade/tempo-de-trajeto',
    precoUnidades: 20_000,
    descricao:
      'Tempo de deslocamento e hora de chegada entre dois lugares, por horário de saída e meio. Saída das 17h às 19h é pico: carro e ônibus levam 50% a mais; a pé não muda.',
    atualizacao: 'tempo real',
    periodo: 'sem-data',
    tipos: [...TIPOS_DE_ATRACAO, 'ponto-de-partida'],
    parametros: esquemaMobilidade,
    exemploDeEntrada: { origem: 'museu-historico', destino: 'barco-baia', saida: '14:00' },
  },
};

export function formatUsdc(unidades: number): string {
  if (!Number.isSafeInteger(unidades) || unidades < 0) {
    throw new Error(`Valor em unidades de USDC inválido: ${String(unidades)}`);
  }
  const escala = 10 ** ATIVO.casasDecimais;
  const inteiro = Math.trunc(unidades / escala);
  const fracao = String(unidades % escala)
    .padStart(ATIVO.casasDecimais, '0')
    .replace(/0+$/, '')
    .padEnd(2, '0');
  return `${String(inteiro)}.${fracao}`;
}
