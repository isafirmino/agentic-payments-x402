import { z } from 'zod';
import { esquemaDoClientId, isOrigemSegura, tratarVazioComoAusente } from '../config.js';

const API_PADRAO = 'http://127.0.0.1:3002';
const ERRO_LOGIN =
  'COGNITO_URL_DE_LOGIN precisa ser a URL https completa da tela de login, sem caminho, como https://exemplo.auth.us-east-1.amazoncognito.com.';
const ERRO_API =
  'API_URL precisa ser uma URL https, ou http só para a própria máquina, sem caminho, usuário, senha, query ou fragmento.';

export interface ConfigDaCli {
  urlDeLogin: string;
  clientId: string;
  urlDaApi: string;
}

export type ResultadoConfigDaCli =
  { ok: true; config: ConfigDaCli } | { ok: false; erros: string[] };

function getOrigem(valor: string): string {
  return new URL(valor).origin;
}

const schema = z.object({
  COGNITO_URL_DE_LOGIN: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({
        protocol: /^https$/,
        error: ({ input }) =>
          input === undefined ? 'COGNITO_URL_DE_LOGIN é obrigatório.' : ERRO_LOGIN,
        abort: true,
      })
      .refine(isOrigemSegura, ERRO_LOGIN)
      .transform(getOrigem),
  ),
  COGNITO_CLIENT_ID: esquemaDoClientId,
  API_URL: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https?$/, error: ERRO_API, abort: true })
      .refine(isOrigemSegura, ERRO_API)
      .transform(getOrigem)
      .default(API_PADRAO),
  ),
});

export function loadConfigDaCli(env: Record<string, string | undefined>): ResultadoConfigDaCli {
  const resultado = schema.safeParse(env);
  if (!resultado.success) {
    return { ok: false, erros: resultado.error.issues.map((issue) => issue.message) };
  }
  const { COGNITO_URL_DE_LOGIN, COGNITO_CLIENT_ID, API_URL } = resultado.data;
  return {
    ok: true,
    config: { urlDeLogin: COGNITO_URL_DE_LOGIN, clientId: COGNITO_CLIENT_ID, urlDaApi: API_URL },
  };
}
