import type { Compra, EtapaDoAgente } from '../api/cliente.js';
import { formatUsdc } from './teto.js';

type Acao = EtapaDoAgente['acao'];
type Situacao = EtapaDoAgente['situacao'];

export interface DescricaoDaEtapa {
  readonly titulo: string;
  readonly detalhe: string;
  readonly preco: string;
  readonly situacao: Situacao;
  readonly hash: string | undefined;
}

const PRECOS: Record<Acao, bigint> = {
  catalogo: 0n,
  agenda: 10_000n,
  bilheteria: 30_000n,
  mobilidade: 20_000n,
  indicacao: 0n,
};

const FORNECEDORES: Record<Acao, string> = {
  catalogo: 'Catálogo',
  agenda: 'Agenda',
  bilheteria: 'Bilheteria',
  mobilidade: 'Mobilidade',
  indicacao: 'Astra',
};

const INFORMACOES: Record<Acao, string> = {
  catalogo: 'a lista de passeios e fornecedores',
  agenda: 'os horários e preços por dia',
  bilheteria: 'as vagas e os preços de hoje',
  mobilidade: 'o tempo de trajeto',
  indicacao: 'o cartão de reserva',
};

const TIPOS = new Map([
  ['barco', 'passeio de barco'],
  ['museu', 'museu'],
  ['trilha', 'trilha'],
  ['city-tour', 'city tour'],
  ['oficina-gastronomica', 'oficina gastronômica'],
]);

const MEIOS = new Map([
  ['carro', 'de carro'],
  ['onibus', 'de ônibus'],
  ['a-pe', 'a pé'],
]);

const LUGARES = new Map([
  ['barco-baia', 'Passeio de barco pela baía'],
  ['barco-lagoa', 'Passeio de barco na lagoa'],
  ['museu-historico', 'Museu Histórico'],
  ['museu-arte', 'Museu de Arte'],
  ['trilha-farol', 'Trilha do farol'],
  ['trilha-dunas', 'Trilha das dunas'],
  ['city-tour', 'City tour pelo centro histórico'],
  ['oficina-frutos-do-mar', 'Oficina de frutos do mar'],
  ['centro', 'Centro'],
  ['lagoa-da-conceicao', 'Lagoa da Conceição'],
  ['aeroporto', 'Aeroporto'],
]);

function describeLugar(id: string): string {
  return LUGARES.get(id) ?? id;
}

function formatDia(data: string): string {
  const [, mes, dia] = data.split('-');
  return mes === undefined || dia === undefined ? data : `${dia}/${mes}`;
}

function describeConsulta({ consulta }: EtapaDoAgente): string {
  const partes: string[] = [];
  if (consulta.origem !== undefined && consulta.destino !== undefined) {
    partes.push(`${describeLugar(consulta.origem)} → ${describeLugar(consulta.destino)}`);
  }
  if (consulta.atracao !== undefined) {
    partes.push(describeLugar(consulta.atracao));
  }
  if (consulta.tipo !== undefined) {
    partes.push(TIPOS.get(consulta.tipo) ?? consulta.tipo);
  }
  if (consulta.data !== undefined) {
    partes.push(`dia ${formatDia(consulta.data)}`);
  }
  if (consulta.de !== undefined && consulta.ate !== undefined) {
    partes.push(`de ${formatDia(consulta.de)} a ${formatDia(consulta.ate)}`);
  }
  if (consulta.pessoas !== undefined) {
    partes.push(
      consulta.pessoas === 1 ? 'para 1 pessoa' : `para ${String(consulta.pessoas)} pessoas`,
    );
  }
  if (consulta.meio !== undefined) {
    partes.push(MEIOS.get(consulta.meio) ?? consulta.meio);
  }
  if (consulta.saida !== undefined) {
    partes.push(`saindo às ${consulta.saida}`);
  }
  return partes.join(' · ');
}

function updateSituacao(etapa: EtapaDoAgente, compra: Compra | undefined): Situacao {
  if (compra === undefined || etapa.situacao === 'iniciada') {
    return etapa.situacao;
  }
  if (compra.estado === 'confirmada') {
    return 'paga';
  }
  return compra.estado === 'liberada' ? 'falhou' : 'incerta';
}

function describeTitulo(acao: Acao, situacao: Situacao): string {
  const informacao = INFORMACOES[acao];
  const fornecedor = FORNECEDORES[acao];
  if (acao === 'indicacao') {
    switch (situacao) {
      case 'iniciada':
        return 'Conferindo vagas e saldo para o cartão de reserva';
      case 'falhou':
        return 'Não mostrou o cartão de reserva';
      default:
        return 'Mostrou o cartão de reserva';
    }
  }
  if (acao === 'catalogo') {
    switch (situacao) {
      case 'iniciada':
        return `Consultando ${informacao}`;
      case 'falhou':
        return `Não conseguiu consultar ${informacao}`;
      default:
        return `Consultou ${informacao}`;
    }
  }
  switch (situacao) {
    case 'iniciada':
      return `Comprando da ${fornecedor} ${informacao}`;
    case 'paga':
    case 'concluida':
      return `Comprou da ${fornecedor} ${informacao}`;
    case 'incerta':
      return `Pediu à ${fornecedor} ${informacao}, com pagamento ainda sem confirmação`;
    case 'bloqueada':
      return `Não comprou da ${fornecedor} ${informacao}: passaria do seu teto`;
    case 'repetida':
      return `Já tinha pedido à ${fornecedor} ${informacao}; nada foi pago de novo`;
    case 'falhou':
      return `Não conseguiu comprar da ${fornecedor} ${informacao}`;
  }
}

function isGratis(acao: Acao): boolean {
  return acao === 'catalogo' || acao === 'indicacao';
}

function describePreco(etapa: EtapaDoAgente, situacao: Situacao): string {
  if (isGratis(etapa.acao)) {
    return 'grátis';
  }
  if (situacao === 'repetida') {
    return 'sem novo custo';
  }
  if (situacao === 'falhou') {
    return '';
  }
  return `${formatUsdc(etapa.valor ?? PRECOS[etapa.acao])} USDC`;
}

export function describeEtapa(etapa: EtapaDoAgente, compras: readonly Compra[]): DescricaoDaEtapa {
  const compra =
    etapa.reservaId === undefined
      ? undefined
      : compras.find((item) => item.reservaId === etapa.reservaId);
  const situacao = updateSituacao(etapa, compra);
  return {
    titulo: describeTitulo(etapa.acao, situacao),
    detalhe: describeConsulta(etapa),
    preco: describePreco(etapa, situacao),
    situacao,
    hash: compra?.hash,
  };
}

const ANDAMENTOS: Record<Acao, string> = {
  catalogo: 'Procurando passeios para você...',
  agenda: 'Vendo os horários e preços por dia...',
  bilheteria: 'Vendo as vagas e os preços de hoje...',
  mobilidade: 'Calculando o tempo até o passeio...',
  indicacao: 'Conferindo se cabe no seu saldo...',
};

export function describeAndamento(etapas: readonly EtapaDoAgente[]): string {
  const atual = etapas.findLast(({ situacao }) => situacao === 'iniciada');
  return atual === undefined ? 'Preparando sua resposta...' : ANDAMENTOS[atual.acao];
}

export function closeEtapas(etapas: readonly EtapaDoAgente[]): EtapaDoAgente[] {
  return etapas.map((etapa) =>
    etapa.situacao === 'iniciada'
      ? { ...etapa, situacao: isGratis(etapa.acao) ? 'falhou' : 'incerta' }
      : etapa,
  );
}
