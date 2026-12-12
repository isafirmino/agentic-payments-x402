import { MEIOS, TIPOS_DE_ATRACAO } from './dados/tipos.js';
import type { TipoLugar } from './dados/tipos.js';

export const REDE = 'eip155:84532';

export const ATIVO = {
  simbolo: 'USDC',
  endereco: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  casasDecimais: 6,
} as const;

export type IdOferta = 'agenda' | 'bilheteria' | 'mobilidade';

export type Periodo = 'cobertura' | 'hoje' | 'sem-data';

export interface Parametro {
  nome: string;
  tipo: string;
  obrigatorio: boolean;
  descricao: string;
}

export interface Oferta {
  id: IdOferta;
  metodo: 'GET';
  rota: string;
  precoUnidades: number;
  descricao: string;
  atualizacao: string;
  periodo: Periodo;
  tipos: readonly TipoLugar[];
  parametros: readonly Parametro[];
}

const LISTA_DE_TIPOS = TIPOS_DE_ATRACAO.join(', ');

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
    parametros: [
      {
        nome: 'data',
        tipo: 'data ISO (AAAA-MM-DD)',
        obrigatorio: false,
        descricao: 'Um dia da cobertura. Use data ou o intervalo de/ate.',
      },
      {
        nome: 'de',
        tipo: 'data ISO (AAAA-MM-DD)',
        obrigatorio: false,
        descricao: 'Início do intervalo, junto com ate; até 14 dias dentro da cobertura.',
      },
      {
        nome: 'ate',
        tipo: 'data ISO (AAAA-MM-DD)',
        obrigatorio: false,
        descricao: 'Fim do intervalo, junto com de.',
      },
      {
        nome: 'tipo',
        tipo: `um de: ${LISTA_DE_TIPOS}`,
        obrigatorio: false,
        descricao: 'Filtra as atrações por tipo.',
      },
    ],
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
    parametros: [
      {
        nome: 'atracao',
        tipo: 'id de uma atração (ver lugares)',
        obrigatorio: false,
        descricao: 'Uma atração. Informe atracao ou tipo, não os dois.',
      },
      {
        nome: 'tipo',
        tipo: `um de: ${LISTA_DE_TIPOS}`,
        obrigatorio: false,
        descricao: 'Todas as atrações do tipo. Informe atracao ou tipo, não os dois.',
      },
      {
        nome: 'pessoas',
        tipo: 'inteiro ≥ 1',
        obrigatorio: false,
        descricao: 'Só devolve sessões com vagas para o grupo inteiro.',
      },
    ],
  },
  mobilidade: {
    id: 'mobilidade',
    metodo: 'GET',
    rota: '/mobilidade/tempo-de-trajeto',
    precoUnidades: 20_000,
    descricao: 'Tempo de deslocamento entre dois lugares, por horário de saída e meio.',
    atualizacao: 'tempo real',
    periodo: 'sem-data',
    tipos: [...TIPOS_DE_ATRACAO, 'ponto-de-partida'],
    parametros: [
      {
        nome: 'origem',
        tipo: 'id de um lugar (ver lugares)',
        obrigatorio: true,
        descricao: 'Atração ou ponto de partida de onde se sai.',
      },
      {
        nome: 'destino',
        tipo: 'id de um lugar (ver lugares)',
        obrigatorio: true,
        descricao: 'Atração ou ponto de partida aonde se quer chegar.',
      },
      {
        nome: 'saida',
        tipo: 'horário HH:MM',
        obrigatorio: true,
        descricao: 'Horário de saída, no fuso America/Sao_Paulo.',
      },
      {
        nome: 'meio',
        tipo: `um de: ${MEIOS.join(', ')}`,
        obrigatorio: false,
        descricao: 'Meio de transporte; sem ele, vêm todos os disponíveis.',
      },
    ],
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

export function toPrecoX402(oferta: Oferta): `$${string}` {
  return `$${formatUsdc(oferta.precoUnidades)}`;
}
