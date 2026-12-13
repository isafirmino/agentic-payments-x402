import type { Handler, MiddlewareHandler } from 'hono';
import { FUSO, getDataLocal, getInstanteLocal } from '../dados/calendario.js';
import { getPrecoBaseCentavos, listSessoesDoDia } from '../dados/grade.js';
import { ATRACOES, findAtracao } from '../dados/lugares.js';
import type { Atracao, TipoAtracao } from '../dados/tipos.js';
import { respondErro } from '../erro.js';
import { esquemaBilheteria, formatIssues, isTipoNaoCoberto, readQuery } from '../parametros.js';
import { calculatePrecoFinal } from '../preco.js';
import type { PrecoFinal } from '../preco.js';

export interface ConsultaBilheteria {
  atracoes: readonly Atracao[];
  pessoas?: number;
}

export interface AmbienteBilheteria {
  Variables: { consultaBilheteria: ConsultaBilheteria };
}

export interface SessaoBilheteria extends PrecoFinal {
  horario: string;
  vagas: number;
}

export interface AtracaoBilheteria {
  id: string;
  nome: string;
  tipo: TipoAtracao;
  sessoes: SessaoBilheteria[];
}

export interface Bilheteria {
  fonte: 'bilheteria';
  simulado: true;
  atualizadoEm: string;
  fuso: string;
  moeda: 'BRL';
  data: string;
  pessoas: number | null;
  atracoes: AtracaoBilheteria[];
}

export function validateBilheteria(): MiddlewareHandler<AmbienteBilheteria> {
  return async (c, next) => {
    const leitura = readQuery(c.req.queries());
    if (!leitura.ok) {
      return respondErro(c, 400, 'parametros_invalidos', leitura.mensagem);
    }
    const { query } = leitura;
    if (isTipoNaoCoberto(query.tipo)) {
      return respondErro(c, 404, 'tipo_nao_coberto', `O tipo ${query.tipo} não é coberto.`);
    }
    const resultado = esquemaBilheteria.safeParse(query);
    if (!resultado.success) {
      return respondErro(c, 400, 'parametros_invalidos', formatIssues(resultado.error.issues));
    }
    const { atracao: idAtracao, tipo, pessoas } = resultado.data;
    let atracoes: readonly Atracao[];
    if (idAtracao === undefined) {
      atracoes = ATRACOES.filter((atracao) => atracao.tipo === tipo);
    } else {
      const atracao = findAtracao(idAtracao);
      if (atracao === undefined) {
        return respondErro(
          c,
          404,
          'atracao_inexistente',
          `A atração ${idAtracao} não existe. Veja os lugares no catálogo.`,
        );
      }
      atracoes = [atracao];
    }
    c.set('consultaBilheteria', pessoas === undefined ? { atracoes } : { atracoes, pessoas });
    await next();
    return undefined;
  };
}

export function buildBilheteria(consulta: ConsultaBilheteria, instante: Date): Bilheteria {
  const data = getDataLocal(instante);
  const pessoas = consulta.pessoas ?? 0;
  return {
    fonte: 'bilheteria',
    simulado: true,
    atualizadoEm: getInstanteLocal(instante),
    fuso: FUSO,
    moeda: 'BRL',
    data,
    pessoas: consulta.pessoas ?? null,
    atracoes: consulta.atracoes.map((atracao) => {
      const precoBaseCentavos = getPrecoBaseCentavos(atracao, data);
      return {
        id: atracao.id,
        nome: atracao.nome,
        tipo: atracao.tipo,
        sessoes: listSessoesDoDia(atracao, data)
          .filter((sessao) => sessao.vagas >= pessoas)
          .map((sessao) => ({
            horario: sessao.horario,
            vagas: sessao.vagas,
            ...calculatePrecoFinal(precoBaseCentavos, sessao.ajusteCentavos),
          })),
      };
    }),
  };
}

export function getBilheteria(agora: () => Date): Handler<AmbienteBilheteria> {
  return (c) => c.json(buildBilheteria(c.get('consultaBilheteria'), agora()));
}
