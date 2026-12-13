import type { Context } from 'hono';
import { FUSO, listDatasCobertas } from '../dados/calendario.js';
import { LUGARES } from '../dados/lugares.js';
import { TIPOS_NAO_COBERTOS } from '../dados/tipos.js';
import type { TipoLugar } from '../dados/tipos.js';
import { ATIVO, OFERTAS, REDE, formatUsdc } from '../ofertas.js';
import type { IdOferta, Oferta } from '../ofertas.js';
import { toJsonSchema } from '../parametros.js';

export interface Intervalo {
  de: string;
  ate: string;
}

export interface OfertaCatalogo {
  id: IdOferta;
  metodo: Oferta['metodo'];
  rota: string;
  preco: { usdc: string; unidades: number };
  descricao: string;
  atualizacao: string;
  cobertura: {
    tipos: readonly TipoLugar[];
    tiposNaoCobertos: readonly string[];
    datas: Intervalo | null;
  };
  parametros: ReturnType<typeof toJsonSchema>;
  rede: typeof REDE;
  ativo: typeof ATIVO;
}

export interface Catalogo {
  simulado: true;
  fuso: string;
  ofertas: OfertaCatalogo[];
  lugares: { id: string; nome: string; tipo: TipoLugar }[];
}

function getCobertura(agora: Date): Intervalo {
  const datas = listDatasCobertas(agora);
  const de = datas[0];
  const ate = datas.at(-1);
  if (de === undefined || ate === undefined) {
    throw new Error('Cobertura de datas vazia');
  }
  return { de, ate };
}

function getDatas(oferta: Oferta, cobertura: Intervalo): Intervalo | null {
  switch (oferta.periodo) {
    case 'cobertura':
      return cobertura;
    case 'hoje':
      return { de: cobertura.de, ate: cobertura.de };
    case 'sem-data':
      return null;
  }
}

export function buildCatalogo(agora: Date): Catalogo {
  const cobertura = getCobertura(agora);
  return {
    simulado: true,
    fuso: FUSO,
    ofertas: Object.values(OFERTAS).map((oferta) => ({
      id: oferta.id,
      metodo: oferta.metodo,
      rota: oferta.rota,
      preco: { usdc: formatUsdc(oferta.precoUnidades), unidades: oferta.precoUnidades },
      descricao: oferta.descricao,
      atualizacao: oferta.atualizacao,
      cobertura: {
        tipos: oferta.tipos,
        tiposNaoCobertos: TIPOS_NAO_COBERTOS,
        datas: getDatas(oferta, cobertura),
      },
      parametros: toJsonSchema(oferta.parametros),
      rede: REDE,
      ativo: ATIVO,
    })),
    lugares: LUGARES.map(({ id, nome, tipo }) => ({ id, nome, tipo })),
  };
}

export function getCatalogo(agora: () => Date) {
  return (c: Context) => c.json(buildCatalogo(agora()));
}
