import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { RequestListener, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import type { createApp } from '../../src/app.js';
import { runComando } from '../../src/cli/run-comando.js';
import type { EnviarPedido, Pedido, ResultadoDoPedido } from '../../src/cli/send-pedido.js';
import { CLIENT_ID, TAREFA, createToken } from '../apoio.js';

export const URL_DE_LOGIN = 'https://exemplo.auth.us-east-1.amazoncognito.com';
export const URL_DA_API = 'http://127.0.0.1:3002';
export const HASH = `0x${'cd'.repeat(32)}`;
export const ENV = { COGNITO_URL_DE_LOGIN: URL_DE_LOGIN, COGNITO_CLIENT_ID: CLIENT_ID };

export const RESUMO_VAZIO = {
  tarefaId: TAREFA,
  teto: '50000',
  disponivel: '50000',
  reservado: '0',
  gastoConfirmado: '0',
  compras: [],
  avisos: [],
};

export const RESUMO_COM_COMPRA = {
  ...RESUMO_VAZIO,
  disponivel: '20000',
  gastoConfirmado: '30000',
  compras: [
    {
      reservaId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      rota: 'bilheteria',
      valor: '30000',
      estado: 'confirmada',
      criadaEm: '2026-12-14T16:05:00.000Z',
      hash: HASH,
    },
  ],
};

export function buildResposta(status: number, corpo: unknown): ResultadoDoPedido {
  return { ok: true, status, corpo };
}

export function buildErro(tipo: string, motivo: string, mensagem: string): unknown {
  return { erro: { tipo, motivo, mensagem } };
}

export async function openServidor(
  responder: RequestListener,
): Promise<{ servidor: Server; url: string; porta: number }> {
  const servidor = createServer(responder).listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = servidor.address() as AddressInfo;
  return { servidor, url: `http://127.0.0.1:${String(port)}`, porta: port };
}

export function createEnvioParaApp(app: ReturnType<typeof createApp>): EnviarPedido {
  return async ({ metodo, url, cabecalhos, corpo }) => {
    const resposta = await app.request(new URL(url).pathname, {
      method: metodo,
      ...(cabecalhos === undefined ? {} : { headers: cabecalhos }),
      ...(corpo === undefined ? {} : { body: corpo }),
    });
    return buildResposta(resposta.status, await resposta.json());
  };
}

export type Navegador = (endereco: URL) => Promise<unknown>;

export const enterComSucesso: Navegador = (entrada) => {
  const retorno = new URL(entrada.searchParams.get('redirect_uri') ?? '');
  retorno.searchParams.set('code', 'codigo-do-cognito');
  retorno.searchParams.set('state', entrada.searchParams.get('state') ?? '');
  return fetch(retorno);
};

export interface OpcoesDaExecucao {
  argumentos?: string[];
  env?: Record<string, string | undefined>;
  linhas?: string[];
  navegador?: Navegador;
  token?: string;
  troca?: ResultadoDoPedido;
  criacao?: ResultadoDoPedido;
  mensagens?: (ResultadoDoPedido | ((pedido: Pedido) => Promise<ResultadoDoPedido>))[];
  resumo?: ResultadoDoPedido;
  api?: EnviarPedido;
  porta?: number;
  prazoDoLoginMs?: number;
  interrupcao?: AbortController;
}

export interface Execucao {
  codigo: number;
  saida: string;
  pedidos: Pedido[];
  entrada: URL | undefined;
  token: string;
  terminal: { aberto: number; fechado: number };
}

export function listMensagens(pedidos: Pedido[]): Pedido[] {
  return pedidos.filter(({ url }) => url.endsWith('/mensagens'));
}

export function listLeituras(pedidos: Pedido[]): Pedido[] {
  return pedidos.filter(({ metodo }) => metodo === 'GET');
}

export async function runCli(opcoes: OpcoesDaExecucao = {}): Promise<Execucao> {
  const token = opcoes.token ?? createToken();
  const linhas = [...(opcoes.linhas ?? [])];
  const mensagens = [...(opcoes.mensagens ?? [])];
  const saida: string[] = [];
  const pedidos: Pedido[] = [];
  const terminal = { aberto: 0, fechado: 0 };
  const controle = opcoes.interrupcao ?? new AbortController();
  let entrada: URL | undefined;

  const responder = async (pedido: Pedido): Promise<ResultadoDoPedido> => {
    if (new URL(pedido.url).origin === URL_DE_LOGIN) {
      return (
        opcoes.troca ??
        buildResposta(200, {
          access_token: token,
          id_token: 'id-token-ignorado',
          refresh_token: 'refresh-token-ignorado',
          token_type: 'Bearer',
          expires_in: 3600,
        })
      );
    }
    if (opcoes.api !== undefined) {
      return opcoes.api(pedido);
    }
    if (pedido.url.endsWith('/tarefas')) {
      return opcoes.criacao ?? buildResposta(201, RESUMO_VAZIO);
    }
    if (pedido.url.endsWith('/mensagens')) {
      const proxima = mensagens.shift();
      if (proxima === undefined) {
        throw new Error('Mensagem inesperada.');
      }
      return typeof proxima === 'function' ? proxima(pedido) : proxima;
    }
    return opcoes.resumo ?? buildResposta(200, RESUMO_VAZIO);
  };

  let semente = 0;
  const codigo = await runComando({
    argumentos: opcoes.argumentos ?? [],
    env: opcoes.env ?? ENV,
    gerarAleatorio: (bytes) => Buffer.alloc(bytes, ++semente),
    portaDoRetorno: opcoes.porta ?? 0,
    ...(opcoes.prazoDoLoginMs === undefined ? {} : { prazoDoLoginMs: opcoes.prazoDoLoginMs }),
    enviar: (pedido) => {
      pedidos.push(pedido);
      return responder(pedido);
    },
    escrever: (texto) => {
      saida.push(texto);
      if (texto.startsWith('https://')) {
        entrada = new URL(texto);
        void (opcoes.navegador ?? enterComSucesso)(entrada);
      }
    },
    getLargura: () => 80,
    abrirTerminal: () => {
      terminal.aberto += 1;
      return {
        interrupcao: controle.signal,
        lerLinha: () => Promise.resolve(controle.signal.aborted ? undefined : linhas.shift()),
        fechar: () => {
          terminal.fechado += 1;
        },
      };
    },
  });
  return { codigo, saida: saida.join('\n'), pedidos, entrada, token, terminal };
}

export function hashDesafio(verificador: string): string {
  return createHash('sha256').update(verificador).digest('base64url');
}
