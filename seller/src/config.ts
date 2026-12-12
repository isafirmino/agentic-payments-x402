import { z } from 'zod';

const FACILITADOR_PADRAO = 'https://x402.org/facilitator';
const ENDERECO_NULO = /^0x0{40}$/;
const PORTA_PADRAO = 3000;
const ERRO_PORTA = 'PORT precisa ser um inteiro entre 1 e 65535.';

function tratarVazioComoAusente(valor: unknown): unknown {
  return valor === '' ? undefined : valor;
}

export interface Config {
  payTo: `0x${string}`;
  facilitatorUrl: string;
  porta: number;
}

export type ResultadoConfig = { ok: true; config: Config } | { ok: false; erros: string[] };

const schema = z.object({
  SELLER_PAY_TO: z
    .string({ error: 'SELLER_PAY_TO é obrigatório.' })
    .regex(
      /^0x[0-9a-fA-F]{40}$/,
      'SELLER_PAY_TO precisa ser um endereço EVM (0x + 40 hexadecimais).',
    )
    .refine((valor) => !ENDERECO_NULO.test(valor), 'SELLER_PAY_TO não pode ser o endereço nulo.'),
  FACILITATOR_URL: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https$/, error: 'FACILITATOR_URL precisa ser uma URL https.' })
      .default(FACILITADOR_PADRAO),
  ),
  PORT: z.preprocess(
    tratarVazioComoAusente,
    z.coerce
      .number({ error: ERRO_PORTA })
      .int(ERRO_PORTA)
      .min(1, ERRO_PORTA)
      .max(65535, ERRO_PORTA)
      .default(PORTA_PADRAO),
  ),
});

export function loadConfig(env: Record<string, string | undefined>): ResultadoConfig {
  const resultado = schema.safeParse(env);
  if (!resultado.success) {
    return { ok: false, erros: resultado.error.issues.map((issue) => issue.message) };
  }
  return {
    ok: true,
    config: {
      payTo: resultado.data.SELLER_PAY_TO as `0x${string}`,
      facilitatorUrl: resultado.data.FACILITATOR_URL,
      porta: resultado.data.PORT,
    },
  };
}
