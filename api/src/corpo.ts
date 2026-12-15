import { bodyLimit } from 'hono/body-limit';
import type { Context, MiddlewareHandler } from 'hono';
import type { Ambiente } from './ambiente.js';
import { respondPedidoInvalido } from './erro.js';

export const TAMANHO_MAXIMO_DO_CORPO = 8 * 1024;

export type ResultadoCorpo = { ok: true; corpo: unknown } | { ok: false };

export function requireJson(): MiddlewareHandler<Ambiente> {
  return async (c, next) => {
    const tipo = (c.req.header('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (tipo !== 'application/json') {
      return respondPedidoInvalido(c, 415, 'content_type', 'O corpo precisa ser application/json.');
    }
    await next();
    return;
  };
}

export function limitCorpo(): MiddlewareHandler<Ambiente> {
  return bodyLimit({
    maxSize: TAMANHO_MAXIMO_DO_CORPO,
    onError: (c) =>
      respondPedidoInvalido(
        c as Context<Ambiente>,
        413,
        'tamanho',
        'O corpo passou do limite de 8 KB.',
      ),
  });
}

export async function readCorpo(c: Context<Ambiente>): Promise<ResultadoCorpo> {
  const texto = await c.req.text();
  try {
    return { ok: true, corpo: JSON.parse(texto) as unknown };
  } catch {
    return { ok: false };
  }
}
