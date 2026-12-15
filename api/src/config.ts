import { REGIAO } from 'buyer/src/config.js';
import { z } from 'zod';

const PORTA_PADRAO = 3002;
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);
const USER_POOL_ID = new RegExp(`^${REGIAO}_[A-Za-z0-9]{1,55}$`);
const AGENT_RUNTIME_ARN = new RegExp(
  `^arn:aws:bedrock-agentcore:${REGIAO}:\\d{12}:runtime\\/[A-Za-z0-9_-]{1,128}$`,
);
const ERRO_PORTA = 'API_PORT precisa ser um inteiro entre 1 e 65535.';
const AGENTE_PADRAO = 'http://127.0.0.1:8080';
const ERRO_AGENTE =
  'AGENTE_URL precisa ser uma origem https, ou http só para localhost, sem caminho, usuário, senha, query ou fragmento.';
const ERRO_RUNTIME = `AGENTE_RUNTIME_ARN precisa ser o ARN de um runtime do Bedrock AgentCore em ${REGIAO}.`;
const ERRO_ORIGEM =
  'ORIGEM_DO_FRONTEND precisa ser uma origem https, ou http só para localhost, sem caminho, usuário, senha, query ou fragmento.';

export function tratarVazioComoAusente(valor: unknown): unknown {
  return valor === '' ? undefined : valor;
}

export function isOrigemSegura(valor: string): boolean {
  const url = new URL(valor);
  const protocoloAceito =
    url.protocol === 'https:' || (url.protocol === 'http:' && HOSTS_LOCAIS.has(url.hostname));
  return (
    protocoloAceito &&
    url.pathname === '/' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === ''
  );
}

export interface Config {
  userPoolId: string;
  clientId: string;
  porta: number;
  agenteUrl: string;
  agenteRuntimeArn?: string;
  origemDoFrontend?: string;
}

export type ResultadoConfig = { ok: true; config: Config } | { ok: false; erros: string[] };

export const esquemaDoClientId = z.preprocess(
  tratarVazioComoAusente,
  z.string({ error: 'COGNITO_CLIENT_ID é obrigatório.' }).regex(/^[A-Za-z0-9]{1,128}$/, {
    error: 'COGNITO_CLIENT_ID precisa ter só letras e números.',
  }),
);

const schema = z.object({
  COGNITO_USER_POOL_ID: z.preprocess(
    tratarVazioComoAusente,
    z.string({ error: 'COGNITO_USER_POOL_ID é obrigatório.' }).regex(USER_POOL_ID, {
      error: `COGNITO_USER_POOL_ID precisa ser o id de um user pool em ${REGIAO}, como ${REGIAO}_Exemplo12.`,
    }),
  ),
  COGNITO_CLIENT_ID: esquemaDoClientId,
  API_PORT: z.preprocess(
    tratarVazioComoAusente,
    z
      .string()
      .regex(/^\d{1,5}$/, { error: ERRO_PORTA, abort: true })
      .transform(Number)
      .refine((porta) => porta >= 1 && porta <= 65_535, ERRO_PORTA)
      .default(PORTA_PADRAO),
  ),
  AGENTE_URL: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https?$/, error: ERRO_AGENTE, abort: true })
      .refine(isOrigemSegura, ERRO_AGENTE)
      .transform((valor) => new URL(valor).origin)
      .optional(),
  ),
  AGENTE_RUNTIME_ARN: z.preprocess(
    tratarVazioComoAusente,
    z.string().regex(AGENT_RUNTIME_ARN, { error: ERRO_RUNTIME }).optional(),
  ),
  ORIGEM_DO_FRONTEND: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https?$/, error: ERRO_ORIGEM, abort: true })
      .refine(isOrigemSegura, ERRO_ORIGEM)
      .transform((valor) => new URL(valor).origin)
      .optional(),
  ),
});

export function loadConfig(env: Record<string, string | undefined>): ResultadoConfig {
  const resultado = schema.safeParse(env);
  if (!resultado.success) {
    return { ok: false, erros: resultado.error.issues.map((issue) => issue.message) };
  }
  const {
    COGNITO_USER_POOL_ID,
    COGNITO_CLIENT_ID,
    API_PORT,
    AGENTE_URL,
    AGENTE_RUNTIME_ARN,
    ORIGEM_DO_FRONTEND,
  } = resultado.data;
  const emLambda = tratarVazioComoAusente(env.AWS_LAMBDA_FUNCTION_NAME) !== undefined;
  if (emLambda && AGENTE_RUNTIME_ARN === undefined && AGENTE_URL === undefined) {
    return {
      ok: false,
      erros: ['Na Lambda, defina AGENTE_RUNTIME_ARN ou AGENTE_URL explicitamente.'],
    };
  }
  return {
    ok: true,
    config: {
      userPoolId: COGNITO_USER_POOL_ID,
      clientId: COGNITO_CLIENT_ID,
      porta: API_PORT,
      agenteUrl: AGENTE_URL ?? AGENTE_PADRAO,
      ...(AGENTE_RUNTIME_ARN === undefined ? {} : { agenteRuntimeArn: AGENTE_RUNTIME_ARN }),
      ...(ORIGEM_DO_FRONTEND === undefined ? {} : { origemDoFrontend: ORIGEM_DO_FRONTEND }),
    },
  };
}
