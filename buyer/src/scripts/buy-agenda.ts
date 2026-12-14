import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { STSClient } from '@aws-sdk/client-sts';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { buildUrlDaAgenda } from '../agenda.js';
import {
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from '../blockchain.js';
import { createClientePagador } from '../cliente.js';
import type { CompraConcluida } from '../cliente.js';
import { REGIAO, loadConfig } from '../config.js';
import {
  createFetchRegistrado,
  createRegistro,
  formatEvidencia,
  getMensagemDaFalha,
  readDado,
} from '../evidencia.js';
import { getEnderecoCarteira } from '../kms.js';
import { assumeRolePagamento } from '../sessao.js';
import { USUARIO_LOCAL, createTarefa } from '../tarefa.js';
import { TETO_PADRAO, formatUsdc } from '../teto.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const config = loadConfig(process.env);
if (!config.ok) {
  encerrar(config.erros.join('\n'));
}
const tarefa = await createTarefa(
  DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGIAO })),
  { teto: TETO_PADRAO, usuarioId: USUARIO_LOCAL },
);
if (!tarefa.ok) {
  encerrar(tarefa.erro);
}
console.log(`Tarefa ${tarefa.tarefa.id} criada com teto de ${formatUsdc(TETO_PADRAO)} USDC.`);

const sessao = await assumeRolePagamento(new STSClient({ region: REGIAO }));
if (!sessao.ok) {
  encerrar(sessao.erro);
}
const kms = new KMSClient({ region: REGIAO, credentials: sessao.credenciais });
const resultado = await getEnderecoCarteira(kms);
if (!resultado.ok) {
  encerrar(resultado.erro);
}
const { carteira } = resultado;
console.log(`Carteira do buyer: ${carteira.endereco}`);

const registro = createRegistro();
let compra: CompraConcluida | undefined;
const fetchPagador = createClientePagador({
  kms,
  carteira,
  payTo: config.config.payTo,
  sellerUrl: config.config.sellerUrl,
  orcamento: {
    dynamo: DynamoDBDocumentClient.from(
      new DynamoDBClient({ region: REGIAO, credentials: sessao.credenciais }),
    ),
    tarefaId: tarefa.tarefa.id,
    consulta: createConsultaBlockchain(
      createRpcBaseSepolia(createTransporteHttp(config.config.rpcUrl)),
    ),
  },
  aoAvisar: (mensagem) => {
    console.error(mensagem);
  },
  aoConcluirCompra: (concluida) => {
    compra = concluida;
    console.log(
      `Reserva ${concluida.reservaId}: ${concluida.estado}${concluida.hash === undefined ? '' : `, hash ${concluida.hash} lido da blockchain`}.`,
    );
  },
  fetch: createFetchRegistrado(globalThis.fetch, registro),
});

try {
  const resposta = await fetchPagador(buildUrlDaAgenda(config.config.sellerUrl, new Date()));
  registro.status = resposta.status;
  registro.dado = await readDado(resposta);
} catch (erro) {
  console.log(formatEvidencia(registro).join('\n'));
  encerrar(getMensagemDaFalha(erro));
}
console.log(formatEvidencia(registro).join('\n'));
if (compra?.estado !== 'confirmada') {
  encerrar(
    `A compra não foi confirmada na blockchain. Confira depois do prazo da autorização: npm run conferir -- ${tarefa.tarefa.id}`,
  );
}
