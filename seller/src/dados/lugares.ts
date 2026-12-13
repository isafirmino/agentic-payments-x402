import type { Atracao, DiaDaSemana, Lugar, PontoDePartida } from './tipos.js';

const TODOS_OS_DIAS: readonly DiaDaSemana[] = [0, 1, 2, 3, 4, 5, 6];
const FIM_DE_SEMANA: readonly DiaDaSemana[] = [0, 6];

export const ATRACOES: readonly Atracao[] = [
  {
    id: 'barco-baia',
    nome: 'Passeio de barco pela baía',
    tipo: 'barco',
    zona: 'norte',
    precoBaseCentavos: { semana: 12000, fimDeSemana: 14500 },
    sessoes: [
      { horario: '09:00', vagas: 0, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '11:00', vagas: 2, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '14:30', vagas: 6, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '16:00', vagas: 8, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '17:30', vagas: 12, ajusteCentavos: 3000, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'barco-lagoa',
    nome: 'Passeio de barco na lagoa',
    tipo: 'barco',
    zona: 'leste',
    precoBaseCentavos: { semana: 8000, fimDeSemana: 9500 },
    sessoes: [
      { horario: '10:00', vagas: 10, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '15:00', vagas: 3, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'museu-historico',
    nome: 'Museu Histórico',
    tipo: 'museu',
    zona: 'centro',
    precoBaseCentavos: { semana: 3000, fimDeSemana: 3000 },
    sessoes: [
      { horario: '10:00', vagas: 30, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '13:00', vagas: 25, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '15:00', vagas: 0, ajusteCentavos: 1000, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'museu-arte',
    nome: 'Museu de Arte',
    tipo: 'museu',
    zona: 'centro',
    precoBaseCentavos: { semana: 2500, fimDeSemana: 2500 },
    sessoes: [
      { horario: '11:00', vagas: 15, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '16:00', vagas: 1, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'trilha-farol',
    nome: 'Trilha do farol',
    tipo: 'trilha',
    zona: 'sul',
    precoBaseCentavos: { semana: 6000, fimDeSemana: 7000 },
    sessoes: [
      { horario: '07:00', vagas: 10, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '15:30', vagas: 4, ajusteCentavos: 1500, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'trilha-dunas',
    nome: 'Trilha das dunas',
    tipo: 'trilha',
    zona: 'leste',
    precoBaseCentavos: { semana: 5000, fimDeSemana: 6000 },
    sessoes: [
      { horario: '08:00', vagas: 0, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '16:30', vagas: 6, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'city-tour',
    nome: 'City tour pelo centro histórico',
    tipo: 'city-tour',
    zona: 'centro',
    precoBaseCentavos: { semana: 9000, fimDeSemana: 10000 },
    sessoes: [
      { horario: '09:30', vagas: 20, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
      { horario: '14:00', vagas: 5, ajusteCentavos: 0, dias: TODOS_OS_DIAS },
    ],
  },
  {
    id: 'oficina-frutos-do-mar',
    nome: 'Oficina de frutos do mar',
    tipo: 'oficina-gastronomica',
    zona: 'centro',
    precoBaseCentavos: { semana: 15000, fimDeSemana: 15000 },
    sessoes: [{ horario: '18:00', vagas: 8, ajusteCentavos: 0, dias: FIM_DE_SEMANA }],
  },
];

export const PONTOS_DE_PARTIDA: readonly PontoDePartida[] = [
  { id: 'centro', nome: 'Centro', zona: 'centro' },
  { id: 'lagoa-da-conceicao', nome: 'Lagoa da Conceição', zona: 'leste' },
  { id: 'aeroporto', nome: 'Aeroporto', zona: 'sul' },
];

export const LUGARES: readonly Lugar[] = [
  ...ATRACOES.map(({ id, nome, tipo, zona }) => ({ id, nome, tipo, zona })),
  ...PONTOS_DE_PARTIDA.map(({ id, nome, zona }) => ({
    id,
    nome,
    tipo: 'ponto-de-partida' as const,
    zona,
  })),
];

export function findLugar(id: string): Lugar | undefined {
  return LUGARES.find((lugar) => lugar.id === id);
}

export function findAtracao(id: string): Atracao | undefined {
  return ATRACOES.find((atracao) => atracao.id === id);
}
