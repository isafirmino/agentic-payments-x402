import type { Context } from 'hono';
import type { z } from 'zod';
import { respondErro } from './erro.js';
import { formatIssues, isTipoNaoCoberto, readQuery } from './parametros.js';
import type { Esquema } from './parametros.js';

export type ResultadoDaQuery<T> = { ok: true; dados: T } | { ok: false; resposta: Response };

export interface OpcoesDaQuery {
  checarTipoNaoCoberto: boolean;
}

export function parseQuery<T extends Esquema>(
  c: Context,
  esquema: T,
  opcoes: OpcoesDaQuery,
): ResultadoDaQuery<z.output<T>> {
  const leitura = readQuery(c.req.queries());
  if (!leitura.ok) {
    return { ok: false, resposta: respondErro(c, 400, 'parametros_invalidos', leitura.mensagem) };
  }
  const { query } = leitura;
  if (opcoes.checarTipoNaoCoberto && isTipoNaoCoberto(query.tipo)) {
    return {
      ok: false,
      resposta: respondErro(c, 404, 'tipo_nao_coberto', `O tipo ${query.tipo} não é coberto.`),
    };
  }
  const resultado = esquema.safeParse(query);
  if (!resultado.success) {
    return {
      ok: false,
      resposta: respondErro(c, 400, 'parametros_invalidos', formatIssues(resultado.error.issues)),
    };
  }
  return { ok: true, dados: resultado.data as z.output<T> };
}
