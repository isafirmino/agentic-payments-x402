import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { REGIAO } from '../config.js';
import { USUARIO_LOCAL, createTarefa } from '../tarefa.js';
import { formatUsdc, parseTeto } from '../teto.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const teto = parseTeto(
  process.argv[2] ?? encerrar('Uso: npm run criar-tarefa -- <teto em USDC, ex.: 0,05>'),
);
if (!teto.ok) {
  encerrar(teto.erro);
}
const tarefa = await createTarefa(
  DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGIAO })),
  { teto: teto.unidades, usuarioId: USUARIO_LOCAL },
);
if (!tarefa.ok) {
  encerrar(tarefa.erro);
}
console.log(`Tarefa ${tarefa.tarefa.id} criada com teto de ${formatUsdc(teto.unidades)} USDC.`);
console.log(`Use no agente: uv run conversar --tarefa ${tarefa.tarefa.id}`);
