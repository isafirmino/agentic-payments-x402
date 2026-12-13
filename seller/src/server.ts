import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createFacilitador } from './x402.js';

const resultado = loadConfig(process.env);
if (!resultado.ok) {
  console.error(JSON.stringify({ mensagem: 'Configuração inválida', erros: resultado.erros }));
  process.exit(1);
}

const { config } = resultado;

serve(
  {
    fetch: createApp({ config, facilitador: createFacilitador(config) }).fetch,
    port: config.porta,
  },
  (info) => {
    console.log(JSON.stringify({ mensagem: 'Seller ouvindo', porta: info.port }));
  },
);
