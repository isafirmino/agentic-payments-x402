import { handle } from '@hono/aws-lambda';
import { loadConfig } from './config.js';
import { createAppDaConfig } from './montagem.js';

const resultado = loadConfig(process.env);
if (!resultado.ok) {
  throw new Error(`Configuração inválida: ${resultado.erros.join(' ')}`);
}

export const handler = handle(createAppDaConfig(resultado.config));
