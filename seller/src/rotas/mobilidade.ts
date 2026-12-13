import type { Handler, MiddlewareHandler } from 'hono';
import { FUSO, getInstanteLocal } from '../dados/calendario.js';
import { findLugar } from '../dados/lugares.js';
import type { Lugar, Meio, TipoLugar } from '../dados/tipos.js';
import { respondErro } from '../erro.js';
import { esquemaMobilidade } from '../parametros.js';
import { parseQuery } from '../validacao.js';
import { isPico, listTrajetos } from '../trajeto.js';
import type { Trajeto } from '../trajeto.js';

export interface ConsultaMobilidade {
  origem: Lugar;
  destino: Lugar;
  saida: string;
  trajetos: Trajeto[];
}

export interface AmbienteMobilidade {
  Variables: { consultaMobilidade: ConsultaMobilidade };
}

export interface LugarMobilidade {
  id: string;
  nome: string;
  tipo: TipoLugar;
}

export interface Mobilidade {
  fonte: 'mobilidade';
  simulado: true;
  atualizadoEm: string;
  fuso: string;
  origem: LugarMobilidade;
  destino: LugarMobilidade;
  saida: string;
  pico: boolean;
  trajetos: Trajeto[];
}

const NOMES_DOS_MEIOS: Record<Meio, string> = { carro: 'carro', onibus: 'ônibus', 'a-pe': 'a pé' };

export function validateMobilidade(): MiddlewareHandler<AmbienteMobilidade> {
  return async (c, next) => {
    const resultado = parseQuery(c, esquemaMobilidade, { checarTipoNaoCoberto: false });
    if (!resultado.ok) {
      return resultado.resposta;
    }
    const { origem: idOrigem, destino: idDestino, saida, meio } = resultado.dados;
    const origem = findLugar(idOrigem);
    const destino = findLugar(idDestino);
    const inexistentes = [
      ...(origem === undefined ? [idOrigem] : []),
      ...(destino === undefined ? [idDestino] : []),
    ];
    if (origem === undefined || destino === undefined) {
      return respondErro(
        c,
        404,
        'lugar_inexistente',
        `Lugar inexistente: ${inexistentes.join(', ')}. Veja os lugares no catálogo.`,
      );
    }
    if (origem.id === destino.id) {
      return respondErro(c, 400, 'parametros_invalidos', 'origem e destino devem ser diferentes.');
    }
    const trajetos = listTrajetos(origem.id, destino.id, saida, meio);
    if (trajetos === undefined || (meio === undefined && trajetos.length === 0)) {
      throw new Error(`Sem trajeto entre ${origem.id} e ${destino.id}`);
    }
    if (meio !== undefined && trajetos.length === 0) {
      return respondErro(
        c,
        404,
        'meio_indisponivel',
        `Não há trajeto ${NOMES_DOS_MEIOS[meio]} de ${origem.nome} até ${destino.nome}.`,
      );
    }
    c.set('consultaMobilidade', { origem, destino, saida, trajetos });
    await next();
    return undefined;
  };
}

function toLugarMobilidade({ id, nome, tipo }: Lugar): LugarMobilidade {
  return { id, nome, tipo };
}

export function buildMobilidade(consulta: ConsultaMobilidade, instante: Date): Mobilidade {
  return {
    fonte: 'mobilidade',
    simulado: true,
    atualizadoEm: getInstanteLocal(instante),
    fuso: FUSO,
    origem: toLugarMobilidade(consulta.origem),
    destino: toLugarMobilidade(consulta.destino),
    saida: consulta.saida,
    pico: isPico(consulta.saida),
    trajetos: consulta.trajetos,
  };
}

export function getMobilidade(agora: () => Date): Handler<AmbienteMobilidade> {
  return (c) => c.json(buildMobilidade(c.get('consultaMobilidade'), agora()));
}
