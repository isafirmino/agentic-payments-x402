import type { MiddlewareHandler } from 'hono';

export type EscreverLog = (linha: string) => void;

export function logRequisicoes(escrever: EscreverLog): MiddlewareHandler {
  return async (c, next) => {
    const inicio = performance.now();
    await next();
    escrever(
      JSON.stringify({
        metodo: c.req.method,
        rota: c.req.path,
        status: c.res.status,
        duracaoMs: Math.round(performance.now() - inicio),
      }),
    );
  };
}
