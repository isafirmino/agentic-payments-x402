import type { Handler, MiddlewareHandler } from 'hono';
import {
  FUSO,
  addDias,
  getDataLocal,
  getDeslocamentoLocal,
  getHorarioLocal,
  listDatasCobertas,
} from '../dados/calendario.js';
import { getPrecoBaseCentavos, listSessoesDoDia } from '../dados/grade.js';
import { ATRACOES } from '../dados/lugares.js';
import { TIPOS_NAO_COBERTOS } from '../dados/tipos.js';
import type { TipoAtracao } from '../dados/tipos.js';
import { respondErro } from '../erro.js';
import { esquemaAgenda, formatIssues, readQuery } from '../parametros.js';

const HORARIO_DE_ATUALIZACAO = '06:00';

export interface ConsultaAgenda {
  instante: Date;
  datas: string[];
  tipo?: TipoAtracao;
}

export interface AmbienteAgenda {
  Variables: { consultaAgenda: ConsultaAgenda };
}

export interface SessaoAgenda {
  horario: string;
}

export interface AtracaoAgenda {
  id: string;
  nome: string;
  tipo: TipoAtracao;
  precoBaseCentavos: number;
  sessoes: SessaoAgenda[];
}

export interface Agenda {
  fonte: 'agenda';
  simulado: true;
  atualizadoEm: string;
  fuso: string;
  moeda: 'BRL';
  datas: { data: string; atracoes: AtracaoAgenda[] }[];
}

function isTipoNaoCoberto(tipo: string | undefined): boolean {
  return TIPOS_NAO_COBERTOS.some((naoCoberto) => naoCoberto === tipo);
}

export function validateAgenda(agora: () => Date): MiddlewareHandler<AmbienteAgenda> {
  return async (c, next) => {
    const leitura = readQuery(c.req.queries());
    if (!leitura.ok) {
      return respondErro(c, 400, 'parametros_invalidos', leitura.mensagem);
    }
    const { query } = leitura;
    if (isTipoNaoCoberto(query.tipo)) {
      return respondErro(c, 404, 'tipo_nao_coberto', `O tipo ${query.tipo ?? ''} não é coberto.`);
    }
    const resultado = esquemaAgenda.safeParse(query);
    if (!resultado.success) {
      return respondErro(c, 400, 'parametros_invalidos', formatIssues(resultado.error.issues));
    }
    const { data, de, ate, tipo } = resultado.data;
    const inicio = data ?? de ?? '';
    const fim = data ?? ate ?? '';
    if (inicio > fim) {
      return respondErro(c, 400, 'intervalo_invalido', 'de deve ser anterior ou igual a ate.');
    }
    const instante = agora();
    const cobertura = listDatasCobertas(instante);
    if (!cobertura.includes(inicio) || !cobertura.includes(fim)) {
      return respondErro(
        c,
        400,
        'data_fora_da_cobertura',
        `A agenda cobre de ${cobertura[0] ?? ''} a ${cobertura.at(-1) ?? ''}.`,
      );
    }
    const datas = cobertura.filter((dia) => dia >= inicio && dia <= fim);
    c.set('consultaAgenda', tipo === undefined ? { instante, datas } : { instante, datas, tipo });
    await next();
    return undefined;
  };
}

export function getAtualizadoEm(agora: Date): string {
  const hoje = getDataLocal(agora);
  const dia = getHorarioLocal(agora) >= HORARIO_DE_ATUALIZACAO ? hoje : addDias(hoje, -1);
  return `${dia}T${HORARIO_DE_ATUALIZACAO}:00${getDeslocamentoLocal(agora)}`;
}

export function buildAgenda(consulta: ConsultaAgenda): Agenda {
  const atracoes = ATRACOES.filter(
    (atracao) => consulta.tipo === undefined || atracao.tipo === consulta.tipo,
  );
  return {
    fonte: 'agenda',
    simulado: true,
    atualizadoEm: getAtualizadoEm(consulta.instante),
    fuso: FUSO,
    moeda: 'BRL',
    datas: consulta.datas.map((data) => ({
      data,
      atracoes: atracoes.flatMap((atracao) => {
        const sessoes = listSessoesDoDia(atracao, data);
        if (sessoes.length === 0) {
          return [];
        }
        return [
          {
            id: atracao.id,
            nome: atracao.nome,
            tipo: atracao.tipo,
            precoBaseCentavos: getPrecoBaseCentavos(atracao, data),
            sessoes: sessoes.map((sessao) => ({ horario: sessao.horario })),
          },
        ];
      }),
    })),
  };
}

export function getAgenda(): Handler<AmbienteAgenda> {
  return (c) => c.json(buildAgenda(c.get('consultaAgenda')));
}
