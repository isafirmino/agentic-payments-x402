import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const PORTA_DO_RETORNO = 8976;
export const PRAZO_DO_LOGIN_MS = 5 * 60 * 1000;

const HOST_DO_RETORNO = '127.0.0.1';
const CAMINHO_DO_RETORNO = /^\/entrar(?:\?(.*))?$/;
const FORMATO_DO_CODIGO = /^[\x21-\x7e]{1,2048}$/;

const CABECALHOS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  Connection: 'close',
};

const PAGINAS = {
  recebido: { status: 200, texto: 'Login recebido. Feche esta aba e volte ao terminal.' },
  recusado: { status: 400, texto: 'O login não foi concluído. Volte ao terminal.' },
  repetido: { status: 409, texto: 'Este login já foi recebido. Volte ao terminal.' },
  desconhecido: {
    status: 400,
    texto:
      'Este endereço não é do login em andamento. Use o link mostrado no terminal ou encerre o comando com Ctrl+C e rode de novo.',
  },
  inexistente: { status: 404, texto: 'Página inexistente.' },
} as const;

export type ResultadoDoRetorno =
  { ok: true; codigo: string } | { ok: false; motivo: 'recusado' | 'prazo' };

export interface Retorno {
  endereco: string;
  esperar: () => Promise<ResultadoDoRetorno>;
  fechar: () => void;
}

export type ResultadoDaAbertura =
  { ok: true; retorno: Retorno } | { ok: false; motivo: 'porta_ocupada' | 'falha' };

export interface OpcoesDoRetorno {
  state: string;
  porta?: number;
  prazoMs?: number;
}

type Leitura = ResultadoDoRetorno | 'desconhecido' | 'inexistente';

function isIgual(recebido: string, esperado: string): boolean {
  const [a, b] = [recebido, esperado].map((texto) => createHash('sha256').update(texto).digest());
  return a !== undefined && b !== undefined && timingSafeEqual(a, b);
}

function readRetorno(pedido: IncomingMessage, host: string, state: string): Leitura {
  const encontrado = CAMINHO_DO_RETORNO.exec(pedido.url ?? '');
  if (pedido.method !== 'GET' || pedido.headers.host !== host || encontrado === null) {
    return 'inexistente';
  }
  const parametros = new URLSearchParams(encontrado[1] ?? '');
  const states = parametros.getAll('state');
  if (states.length !== 1 || !isIgual(states[0] ?? '', state)) {
    return 'desconhecido';
  }
  if (parametros.has('error')) {
    return { ok: false, motivo: 'recusado' };
  }
  const codigos = parametros.getAll('code');
  const codigo = codigos[0] ?? '';
  return codigos.length === 1 && FORMATO_DO_CODIGO.test(codigo)
    ? { ok: true, codigo }
    : 'desconhecido';
}

function respondPagina(resposta: ServerResponse, nome: keyof typeof PAGINAS): void {
  const { status, texto } = PAGINAS[nome];
  resposta
    .writeHead(status, CABECALHOS)
    .end(
      `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Entrar</title><p>${texto}</p></html>`,
    );
}

function listenRetorno(servidor: Server, porta: number): Promise<'porta_ocupada' | 'falha' | null> {
  return new Promise((resolve) => {
    servidor.once('error', (erro: NodeJS.ErrnoException) => {
      resolve(erro.code === 'EADDRINUSE' ? 'porta_ocupada' : 'falha');
    });
    servidor.listen({ host: HOST_DO_RETORNO, port: porta, exclusive: true }, () => {
      resolve(null);
    });
  });
}

export async function openRetorno({
  state,
  porta = PORTA_DO_RETORNO,
  prazoMs = PRAZO_DO_LOGIN_MS,
}: OpcoesDoRetorno): Promise<ResultadoDaAbertura> {
  let concluir: (resultado: ResultadoDoRetorno) => void = () => undefined;
  const resultado = new Promise<ResultadoDoRetorno>((resolve) => {
    concluir = resolve;
  });
  let recebido = false;
  let host = '';

  const servidor = createServer((pedido, resposta) => {
    const leitura = readRetorno(pedido, host, state);
    if (typeof leitura === 'string') {
      respondPagina(resposta, leitura);
      return;
    }
    if (recebido) {
      respondPagina(resposta, 'repetido');
      return;
    }
    recebido = true;
    resposta.once('close', () => {
      concluir(leitura);
    });
    respondPagina(resposta, leitura.ok ? 'recebido' : 'recusado');
  });

  const falha = await listenRetorno(servidor, porta);
  if (falha !== null) {
    return { ok: false, motivo: falha };
  }
  host = `${HOST_DO_RETORNO}:${String((servidor.address() as AddressInfo).port)}`;

  const relogio = setTimeout(() => {
    concluir({ ok: false, motivo: 'prazo' });
  }, prazoMs);
  const fechar = (): void => {
    clearTimeout(relogio);
    servidor.close();
    servidor.closeAllConnections();
  };
  return {
    ok: true,
    retorno: {
      endereco: `http://${host}/entrar`,
      esperar: () => resultado.finally(fechar),
      fechar,
    },
  };
}
