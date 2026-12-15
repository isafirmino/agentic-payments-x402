import type { Hono } from 'hono';
import { createInvocador, createInvocadorAgentCore } from './agente.js';
import type { Ambiente } from './ambiente.js';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { createDynamo } from './dynamo.js';
import { createVerificador } from './token.js';

export function createAppDaConfig(config: Config): Hono<Ambiente> {
  const { userPoolId, clientId, agenteUrl, agenteRuntimeArn, origemDoFrontend } = config;
  return createApp({
    verificar: createVerificador({ userPoolId, clientId }),
    dynamo: createDynamo(),
    invocar:
      agenteRuntimeArn === undefined
        ? createInvocador({ url: agenteUrl })
        : createInvocadorAgentCore({ runtimeArn: agenteRuntimeArn }),
    ...(origemDoFrontend === undefined ? {} : { origemDoFrontend }),
  });
}
