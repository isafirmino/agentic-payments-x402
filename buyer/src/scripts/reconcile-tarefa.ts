import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { STSClient } from '@aws-sdk/client-sts';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from '../blockchain.js';
import { reconcileReservas } from '../conferencia.js';
import { REGIAO, loadConfig } from '../config.js';
import { getEnderecoCarteira } from '../kms.js';
import { formatResumoDaConferencia, formatSaldoDaTarefa } from '../resumo.js';
import { assumeRolePagamento } from '../sessao.js';
import { getTarefa } from '../tarefa.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const config = loadConfig(process.env);
if (!config.ok) {
  encerrar(config.erros.join('\n'));
}
const tarefaId = process.argv[2] ?? encerrar('Uso: npm run conferir -- <id da tarefa>');

const sessao = await assumeRolePagamento(new STSClient({ region: REGIAO }));
if (!sessao.ok) {
  encerrar(sessao.erro);
}
const dynamo = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: REGIAO, credentials: sessao.credenciais }),
);
const antes = await getTarefa(dynamo, tarefaId);
if (!antes.ok) {
  encerrar(antes.erro);
}
const carteira = await getEnderecoCarteira(
  new KMSClient({ region: REGIAO, credentials: sessao.credenciais }),
);
if (!carteira.ok) {
  encerrar(carteira.erro);
}

const resultado = await reconcileReservas({
  dynamo,
  consulta: createConsultaBlockchain(
    createRpcBaseSepolia(createTransporteHttp(config.config.rpcUrl)),
  ),
  carteira: carteira.carteira.endereco,
  tarefaId,
});
if (!resultado.ok) {
  encerrar(resultado.erro);
}
console.log(formatResumoDaConferencia(tarefaId, resultado.resumo));
resultado.resumo.avisos.forEach((aviso) => {
  console.error(aviso);
});
const depois = await getTarefa(dynamo, tarefaId);
if (!depois.ok) {
  encerrar(depois.erro);
}
console.log(formatSaldoDaTarefa(depois.tarefa));
