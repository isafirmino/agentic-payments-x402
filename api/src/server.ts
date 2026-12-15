import { serve } from '@hono/node-server';
import { loadConfig } from './config.js';
import { createAppDaConfig } from './montagem.js';

const HOST_DA_API = '127.0.0.1';

const resultado = loadConfig(process.env);
if (!resultado.ok) {
  console.error(JSON.stringify({ mensagem: 'Configuração inválida', erros: resultado.erros }));
  process.exit(1);
}

const { config } = resultado;

serve(
  { fetch: createAppDaConfig(config).fetch, hostname: HOST_DA_API, port: config.porta },
  (info) => {
    console.log(
      JSON.stringify({ mensagem: 'API ouvindo', endereco: info.address, porta: info.port }),
    );
  },
);
