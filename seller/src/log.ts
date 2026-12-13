import type { MiddlewareHandler } from 'hono';

const CABECALHO_DE_LIQUIDACAO = 'PAYMENT-RESPONSE';

export function getTransacao(cabecalho: string | null): string | undefined {
  if (cabecalho === null) {
    return undefined;
  }
  try {
    const liquidacao: unknown = JSON.parse(Buffer.from(cabecalho, 'base64').toString('utf8'));
    if (
      typeof liquidacao === 'object' &&
      liquidacao !== null &&
      'success' in liquidacao &&
      liquidacao.success === true &&
      'transaction' in liquidacao
    ) {
      const { transaction } = liquidacao;
      return typeof transaction === 'string' && /^0x[0-9a-fA-F]{1,128}$/.test(transaction)
        ? transaction
        : undefined;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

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
        transacao: getTransacao(c.res.headers.get(CABECALHO_DE_LIQUIDACAO)),
      }),
    );
  };
}
