import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { STSClient } from '@aws-sdk/client-sts';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from '../blockchain.js';
import { REGIAO, loadConfig } from '../config.js';
import { getEnderecoCarteira } from '../kms.js';
import { assumeRolePagamento, createSessaoRenovavel } from '../sessao.js';
import type { Credenciais } from '../sessao.js';
import { HOST_DO_SERVICO, createServico, createServidor, parsePorta } from '../servico.js';
import type { Acesso, EventoDoServico } from '../servico.js';

function encerrar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const config = loadConfig(process.env);
if (!config.ok) {
  encerrar(config.erros.join('\n'));
}
const porta = parsePorta(process.env.BUYER_PORT);
if (!porta.ok) {
  encerrar(porta.erro);
}
const { payTo, sellerUrl, rpcUrl } = config.config;
const sts = new STSClient({ region: REGIAO });
const getSessao = createSessaoRenovavel(() => assumeRolePagamento(sts));
const inicial = await getSessao();
if (!inicial.ok) {
  encerrar(inicial.erro);
}
const carteira = await getEnderecoCarteira(
  new KMSClient({ region: REGIAO, credentials: inicial.credenciais }),
);
if (!carteira.ok) {
  encerrar(carteira.erro);
}

function registrar(evento: EventoDoServico): void {
  console.log(JSON.stringify(evento));
}

let clientes: { credenciais: Credenciais; acesso: Acesso } | undefined;

const servico = createServico({
  porta: porta.porta,
  sellerUrl,
  payTo,
  carteira: carteira.carteira,
  consulta: createConsultaBlockchain(createRpcBaseSepolia(createTransporteHttp(rpcUrl))),
  getAcesso: async () => {
    const sessao = await getSessao();
    if (!sessao.ok) {
      return sessao;
    }
    if (clientes?.credenciais !== sessao.credenciais) {
      clientes = {
        credenciais: sessao.credenciais,
        acesso: {
          kms: new KMSClient({ region: REGIAO, credentials: sessao.credenciais }),
          dynamo: DynamoDBDocumentClient.from(
            new DynamoDBClient({ region: REGIAO, credentials: sessao.credenciais }),
          ),
        },
      };
    }
    return { ok: true, acesso: clientes.acesso };
  },
  aoRegistrar: registrar,
});

const servidor = createServidor(servico, registrar);
servidor.listen(porta.porta, HOST_DO_SERVICO, () => {
  console.log(
    JSON.stringify({
      mensagem: 'Serviço do buyer ouvindo',
      url: `http://${HOST_DO_SERVICO}:${String(porta.porta)}`,
      carteira: carteira.carteira.endereco,
    }),
  );
});
process.on('SIGINT', () => {
  servidor.close(() => process.exit(0));
});
