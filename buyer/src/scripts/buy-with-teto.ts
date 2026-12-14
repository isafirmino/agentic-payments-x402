import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import type { SignCommand } from '@aws-sdk/client-kms';
import { STSClient } from '@aws-sdk/client-sts';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from '../blockchain.js';
import { createClientePagador } from '../cliente.js';
import type { CompraConcluida } from '../cliente.js';
import { reconcileReservas } from '../conferencia.js';
import { REGIAO, loadConfig } from '../config.js';
import { buildUrlDaBilheteria, buildUrlDaMobilidade } from '../consultas.js';
import {
  createFetchRegistrado,
  createRegistro,
  formatEvidencia,
  getMensagemDaFalha,
  readDado,
} from '../evidencia.js';
import { getEnderecoCarteira } from '../kms.js';
import { ROTAS_PAGAS } from '../precos.js';
import { OrcamentoRecusadoError } from '../reserva.js';
import { formatResumoDaConferencia, formatSaldoDaTarefa } from '../resumo.js';
import { assumeRolePagamento } from '../sessao.js';
import { USUARIO_LOCAL, createTarefa, getTarefa } from '../tarefa.js';
import { formatUsdc, parseTeto } from '../teto.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const config = loadConfig(process.env);
if (!config.ok) {
  encerrar(config.erros.join('\n'));
}
const { payTo, sellerUrl, rpcUrl } = config.config;
const teto = parseTeto(
  process.argv[2] ?? encerrar('Uso: npm run comprar-com-teto -- <teto em USDC, ex.: 0,03>'),
);
if (!teto.ok) {
  encerrar(teto.erro);
}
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

const tarefa = await createTarefa(
  DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGIAO })),
  { teto: teto.unidades, usuarioId: USUARIO_LOCAL },
);
if (!tarefa.ok) {
  encerrar(tarefa.erro);
}
const tarefaId = tarefa.tarefa.id;
console.log(`Tarefa ${tarefaId} criada com teto de ${formatUsdc(teto.unidades)} USDC.`);

const dynamo = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: REGIAO, credentials: sessao.credenciais }),
);
const consulta = createConsultaBlockchain(createRpcBaseSepolia(createTransporteHttp(rpcUrl)));

interface Tentativa {
  compra: CompraConcluida | undefined;
  recusa: OrcamentoRecusadoError | undefined;
  pedidosAoKms: number;
}

async function comprar(rotulo: string, url: URL): Promise<Tentativa> {
  console.log(`\n=== ${rotulo}: ${url.pathname}${url.search} ===`);
  const registro = createRegistro();
  let pedidosAoKms = 0;
  let compra: CompraConcluida | undefined;
  let recusa: OrcamentoRecusadoError | undefined;
  const fetchPagador = createClientePagador({
    kms: {
      send: (comando: SignCommand) => {
        pedidosAoKms += 1;
        return kms.send(comando);
      },
    },
    carteira,
    payTo,
    sellerUrl,
    orcamento: { dynamo, tarefaId, consulta },
    aoAvisar: (mensagem) => {
      console.error(mensagem);
    },
    aoConcluirCompra: (concluida) => {
      compra = concluida;
    },
    fetch: createFetchRegistrado(globalThis.fetch, registro),
  });
  try {
    const resposta = await fetchPagador(url);
    registro.status = resposta.status;
    registro.dado = await readDado(resposta);
    console.log(formatEvidencia(registro).join('\n'));
  } catch (erro) {
    console.log(formatEvidencia(registro).join('\n'));
    if (erro instanceof OrcamentoRecusadoError) {
      recusa = erro;
      console.log(`Bloqueada pelo orçamento (${erro.motivo}): ${getMensagemDaFalha(erro)}`);
    } else {
      console.log(`Falhou: ${getMensagemDaFalha(erro)}`);
    }
  }
  console.log(`Pedidos de Sign ao KMS nesta compra: ${String(pedidosAoKms)}.`);
  if (compra !== undefined) {
    const hash = compra.hash === undefined ? '' : `, hash ${compra.hash} lido da blockchain`;
    console.log(`Reserva ${compra.reservaId}: ${compra.estado}${hash}.`);
  }
  return { compra, recusa, pedidosAoKms };
}

const bilheteria = await comprar('Bilheteria (0,03 USDC)', buildUrlDaBilheteria(sellerUrl));
const mobilidade = await comprar('Mobilidade (0,02 USDC)', buildUrlDaMobilidade(sellerUrl));

console.log('\n=== Resumo da tarefa ===');
const conferencia = await reconcileReservas({
  dynamo,
  consulta,
  carteira: carteira.endereco,
  tarefaId,
});
if (conferencia.ok) {
  console.log(formatResumoDaConferencia(tarefaId, conferencia.resumo));
  conferencia.resumo.avisos.forEach((aviso) => {
    console.error(aviso);
  });
} else {
  console.error(`Conferência não concluída: ${conferencia.erro}`);
}
const saldo = await getTarefa(dynamo, tarefaId);
if (!saldo.ok) {
  encerrar(saldo.erro);
}
console.log(formatSaldoDaTarefa(saldo.tarefa));
const gastoNaBilheteria = bilheteria.compra === undefined ? 0n : ROTAS_PAGAS.bilheteria.valor;
const saldoParaAMobilidade = teto.unidades - gastoNaBilheteria >= ROTAS_PAGAS.mobilidade.valor;
if (!saldoParaAMobilidade && (mobilidade.recusa === undefined || mobilidade.pedidosAoKms !== 0)) {
  encerrar('O teto não cobria a mobilidade, mas ela não foi bloqueada antes da assinatura.');
}
if (bilheteria.compra?.estado !== 'confirmada') {
  encerrar(
    `A bilheteria não foi confirmada na blockchain. Confira depois: npm run conferir -- ${tarefaId}`,
  );
}
