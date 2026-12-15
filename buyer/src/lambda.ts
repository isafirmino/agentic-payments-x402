import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from './blockchain.js';
import { REGIAO, loadConfig } from './config.js';
import { getEnderecoCarteira } from './kms.js';
import { PORTA_PADRAO, TAMANHO_MAXIMO_DO_CORPO, createServico } from './servico.js';
import type { Acesso, EventoDoServico } from './servico.js';

export interface EventoDeFunctionUrl {
  readonly rawPath?: string;
  readonly rawQueryString?: string;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body?: string;
  readonly isBase64Encoded?: boolean;
  readonly requestContext?: {
    readonly http?: {
      readonly method?: string;
      readonly path?: string;
    };
  };
}

export interface RespostaDeFunctionUrl {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

function respondJsonLambda(statusCode: number, corpo: unknown): RespostaDeFunctionUrl {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: JSON.stringify(corpo),
  };
}

function buildRequestDoEvento(evento: EventoDeFunctionUrl): Request | RespostaDeFunctionUrl {
  const metodo = (evento.requestContext?.http?.method ?? 'GET').toUpperCase();
  const caminho = evento.rawPath ?? evento.requestContext?.http?.path ?? '/';
  const query =
    evento.rawQueryString !== undefined && evento.rawQueryString !== ''
      ? `?${evento.rawQueryString}`
      : '';
  const cabecalhos = new Headers();
  for (const [nome, valor] of Object.entries(evento.headers ?? {})) {
    if (typeof valor === 'string') {
      cabecalhos.set(nome, valor);
    }
  }
  const caminhoSeguro = caminho.startsWith('/') ? caminho : `/${caminho}`;
  let corpo: Buffer | undefined;
  if (metodo !== 'GET' && metodo !== 'HEAD' && evento.body !== undefined) {
    corpo = Buffer.from(evento.body, evento.isBase64Encoded ? 'base64' : 'utf8');
    if (corpo.byteLength > TAMANHO_MAXIMO_DO_CORPO) {
      return respondJsonLambda(413, {
        erro: {
          tipo: 'pedido_invalido',
          motivo: 'tamanho',
          mensagem: 'O corpo passou do limite de 8 KB.',
        },
      });
    }
  }
  return new Request(`https://buyer.internal${caminhoSeguro}${query}`, {
    method: metodo,
    headers: cabecalhos,
    ...(corpo === undefined ? {} : { body: new Uint8Array(corpo) }),
  });
}

export function createHandlerDoBuyer(
  obterServico: () => Promise<(pedido: Request) => Promise<Response>>,
): (evento: EventoDeFunctionUrl) => Promise<RespostaDeFunctionUrl> {
  return async (evento) => {
    const pedido = buildRequestDoEvento(evento);
    if (!(pedido instanceof Request)) {
      return pedido;
    }
    try {
      const servico = await obterServico();
      const resposta = await servico(pedido);
      const headers: Record<string, string> = {};
      resposta.headers.forEach((valor, nome) => {
        headers[nome] = valor;
      });
      return {
        statusCode: resposta.status,
        headers,
        body: await resposta.text(),
      };
    } catch {
      return respondJsonLambda(503, {
        erro: {
          tipo: 'indisponivel',
          motivo: 'interno',
          mensagem: 'O serviço de pagamentos não está disponível agora.',
        },
      });
    }
  };
}

let servicoEmCache: Promise<(pedido: Request) => Promise<Response>> | undefined;

async function initServicoDaLambda(): Promise<(pedido: Request) => Promise<Response>> {
  const config = loadConfig(process.env);
  if (!config.ok) {
    throw new Error(`Configuração inválida: ${config.erros.join(' ')}`);
  }
  const { payTo, sellerUrl, rpcUrl } = config.config;
  const kms = new KMSClient({ region: REGIAO });
  const clienteDynamo = new DynamoDBClient({ region: REGIAO });
  const carteira = await getEnderecoCarteira(kms);
  if (!carteira.ok) {
    kms.destroy();
    clienteDynamo.destroy();
    throw new Error(`Falha ao ler a carteira do KMS: ${carteira.erro}`);
  }
  const dynamo = DynamoDBDocumentClient.from(clienteDynamo);
  const acesso: Acesso = { kms, dynamo };
  const aoRegistrar = (evento: EventoDoServico): void => {
    console.log(JSON.stringify(evento));
  };
  return createServico({
    porta: PORTA_PADRAO,
    sellerUrl,
    payTo,
    carteira: carteira.carteira,
    consulta: createConsultaBlockchain(createRpcBaseSepolia(createTransporteHttp(rpcUrl))),
    getAcesso: () => Promise.resolve({ ok: true, acesso }),
    aoRegistrar,
    aceitarQualquerHost: true,
  });
}

function getServicoDaLambda(): Promise<(pedido: Request) => Promise<Response>> {
  servicoEmCache ??= initServicoDaLambda().catch((erro: unknown) => {
    servicoEmCache = undefined;
    throw erro;
  });
  return servicoEmCache;
}

export const handler = createHandlerDoBuyer(getServicoDaLambda);
