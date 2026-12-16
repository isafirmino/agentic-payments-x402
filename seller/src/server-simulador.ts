import { serve } from '@hono/node-server';
import { createSimulador, parseInstante } from './simulador.js';

const instante = parseInstante(process.env.SIMULADOR_AGORA);
const porta = Number(process.env.SIMULADOR_PORTA ?? '3009');
if (instante === undefined || !Number.isInteger(porta) || porta < 1024 || porta > 65535) {
  console.error('Defina SIMULADOR_AGORA com data, hora e fuso, e uma SIMULADOR_PORTA válida.');
  process.exit(1);
}

serve({ fetch: createSimulador(instante).fetch, hostname: '127.0.0.1', port: porta });
