import { KMSClient } from '@aws-sdk/client-kms';
import { STSClient } from '@aws-sdk/client-sts';
import { buildUrlDaAgenda } from '../agenda.js';
import { createClientePagador } from '../cliente.js';
import { REGIAO, loadConfig } from '../config.js';
import {
  createFetchRegistrado,
  createRegistro,
  formatEvidencia,
  getMensagemDaFalha,
  isCompraLiquidada,
  readDado,
} from '../evidencia.js';
import { getEnderecoCarteira } from '../kms.js';
import { assumeRolePagamento } from '../sessao.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const config = loadConfig(process.env);
if (!config.ok) {
  encerrar(config.erros.join('\n'));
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

const registro = createRegistro();
const fetchPagador = createClientePagador({
  kms,
  carteira,
  payTo: config.config.payTo,
  sellerUrl: config.config.sellerUrl,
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
if (!isCompraLiquidada(registro, carteira.endereco)) {
  encerrar('A compra não foi liquidada pela carteira do buyer na Base Sepolia.');
}
