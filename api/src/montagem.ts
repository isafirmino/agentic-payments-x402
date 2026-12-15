import type { Hono } from 'hono';
import { createInvocador } from './agente.js';
import type { Ambiente } from './ambiente.js';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { createDynamo } from './dynamo.js';
import { createVerificador } from './token.js';

export function createAppDaConfig(config: Config): Hono<Ambiente> {
  const { userPoolId, clientId, agenteUrl, origemDoFrontend } = config;
  return createApp({
    verificar: createVerificador({ userPoolId, clientId }),
    dynamo: createDynamo(),
    invocar: createInvocador({ url: agenteUrl }),
    ...(origemDoFrontend === undefined ? {} : { origemDoFrontend }),
  });
}
