import { handle } from '@hono/aws-lambda';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const resultado = loadConfig(process.env);
if (!resultado.ok) {
  throw new Error(`Configuração inválida: ${resultado.erros.join(' ')}`);
}

export const handler = handle(createApp({ config: resultado.config }));
