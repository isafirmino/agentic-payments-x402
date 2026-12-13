declare const logger: { info: (...args: unknown[]) => void };
declare const signature: string;
declare const paymentPayload: object;
declare const tarefaId: string;

// ruleid: log-dado-de-assinatura-ts
console.log('assinado', signature);

// ruleid: log-dado-de-assinatura-ts
logger.info({ tarefaId }, paymentPayload);

// ok: log-dado-de-assinatura-ts
logger.info('pagamento liquidado', tarefaId);
