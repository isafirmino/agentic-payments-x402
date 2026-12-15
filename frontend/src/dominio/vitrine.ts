export type TemaDaIlustracao = 'barco' | 'lagoa' | 'museu' | 'arte' | 'trilha' | 'gastronomia';

export interface PasseioDaVitrine {
  readonly id: string;
  readonly nome: string;
  readonly descricao: string;
  readonly selo: string;
  readonly precoMinimoCentavos: number;
  readonly tema: TemaDaIlustracao;
  readonly pedido: string;
}

export interface ItemDaVitrine {
  readonly nome: string;
  readonly descricao: string;
  readonly preco: string;
}

export const PASSEIOS: readonly PasseioDaVitrine[] = [
  {
    id: 'barco-baia',
    nome: 'Passeio de barco pela baía',
    descricao: 'Saídas de manhã até o fim da tarde',
    selo: 'Mais procurado',
    precoMinimoCentavos: 12_000,
    tema: 'barco',
    pedido: 'Queremos fazer o passeio de barco pela baía hoje. Quais horários ainda têm vaga?',
  },
  {
    id: 'barco-lagoa',
    nome: 'Passeio de barco na lagoa',
    descricao: 'Águas calmas, bom para crianças',
    selo: 'Em família',
    precoMinimoCentavos: 8_000,
    tema: 'lagoa',
    pedido: 'Queremos fazer o passeio de barco na lagoa hoje. Quais horários ainda têm vaga?',
  },
  {
    id: 'trilha-farol',
    nome: 'Trilha do farol',
    descricao: 'Caminhada com vista para o mar',
    selo: 'Ao ar livre',
    precoMinimoCentavos: 6_000,
    tema: 'trilha',
    pedido: 'Quero fazer a trilha do farol. Quando há saídas e quanto custa?',
  },
  {
    id: 'museu-historico',
    nome: 'Museu Histórico',
    descricao: 'No Centro, coberto',
    selo: 'Dia de chuva',
    precoMinimoCentavos: 3_000,
    tema: 'museu',
    pedido: 'Quero visitar o Museu Histórico hoje. Quais horários ainda têm vaga?',
  },
  {
    id: 'museu-arte',
    nome: 'Museu de Arte',
    descricao: 'No Centro, coberto',
    selo: 'Dia de chuva',
    precoMinimoCentavos: 2_500,
    tema: 'arte',
    pedido: 'Quero visitar o Museu de Arte hoje. Quais horários ainda têm vaga?',
  },
  {
    id: 'oficina-frutos-do-mar',
    nome: 'Oficina de frutos do mar',
    descricao: 'Fins de semana, no começo da noite',
    selo: 'Gastronomia',
    precoMinimoCentavos: 15_000,
    tema: 'gastronomia',
    pedido: 'Quando acontece a oficina de frutos do mar e quanto custa?',
  },
];

export const HOTEIS: readonly ItemDaVitrine[] = [
  { nome: 'Pousada da Enseada', descricao: 'Norte da ilha · café incluso', preco: 'R$ 320,00' },
  { nome: 'Hotel Ponte Velha', descricao: 'Centro · perto dos museus', preco: 'R$ 410,00' },
  { nome: 'Casa da Lagoa', descricao: 'Lagoa da Conceição · cozinha', preco: 'R$ 375,00' },
];

export const CARROS: readonly ItemDaVitrine[] = [
  { nome: 'Compacto', descricao: '4 lugares · câmbio manual', preco: 'R$ 139,00' },
  { nome: 'Sedã', descricao: '5 lugares · automático', preco: 'R$ 219,00' },
  { nome: 'Minivan', descricao: '7 lugares · automático', preco: 'R$ 349,00' },
];
