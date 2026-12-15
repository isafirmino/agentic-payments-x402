import { randomBytes } from 'node:crypto';
import { LARGURA_PADRAO } from './format-resumo.js';
import { runComando } from './run-comando.js';
import { sendPedido } from './send-pedido.js';
import { openTerminal } from './terminal.js';

process.exitCode = await runComando({
  argumentos: process.argv.slice(2),
  env: process.env,
  enviar: sendPedido,
  gerarAleatorio: randomBytes,
  escrever: (texto) => {
    process.stdout.write(`${texto}\n`);
  },
  getLargura: () => process.stdout.columns || LARGURA_PADRAO,
  abrirTerminal: () =>
    openTerminal({
      entrada: process.stdin,
      saida: process.stdout,
      sinais: process,
      interativo: process.stdin.isTTY,
      forcarSaida: () => process.exit(130),
    }),
});
