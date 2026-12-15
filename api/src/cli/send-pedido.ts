import { request as requestHttp } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { request as requestHttps } from 'node:https';

const TAMANHO_MAXIMO_DA_RESPOSTA = 1024 * 1024;

export interface Pedido {
  metodo: 'GET' | 'POST';
  url: string;
  cabecalhos?: Record<string, string>;
  corpo?: string;
  prazoMs: number;
  tamanhoMaximo?: number;
  interrupcao?: AbortSignal;
}

export type FalhaDoPedido = 'rede' | 'prazo' | 'interrompido' | 'tamanho';

export type ResultadoDoPedido =
  { ok: true; status: number; corpo: unknown } | { ok: false; motivo: FalhaDoPedido };

export type EnviarPedido = (pedido: Pedido) => Promise<ResultadoDoPedido>;

function openPedido(pedido: Pedido, sinal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const url = new URL(pedido.url);
    const request = url.protocol === 'https:' ? requestHttps : requestHttp;
    const corpo = pedido.corpo === undefined ? undefined : Buffer.from(pedido.corpo);
    const aberto = request(
      url,
      {
        method: pedido.metodo,
        agent: false,
        signal: sinal,
        headers: {
          Accept: 'application/json',
          ...pedido.cabecalhos,
          ...(corpo === undefined ? {} : { 'Content-Length': corpo.length }),
        },
      },
      resolve,
    );
    aberto.on('error', reject);
    aberto.on('close', () => {
      reject(new Error('Conexão encerrada sem resposta.'));
    });
    aberto.end(corpo);
  });
}

async function readTexto(resposta: IncomingMessage, maximo: number): Promise<string | undefined> {
  const partes: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of resposta as AsyncIterable<Buffer>) {
    tamanho += parte.length;
    if (tamanho > maximo) {
      return undefined;
    }
    partes.push(parte);
  }
  return Buffer.concat(partes).toString('utf8');
}

function parseJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

export const sendPedido: EnviarPedido = async (pedido) => {
  const { interrupcao, prazoMs, tamanhoMaximo = TAMANHO_MAXIMO_DA_RESPOSTA } = pedido;
  const prazo = AbortSignal.timeout(prazoMs);
  const sinal = interrupcao === undefined ? prazo : AbortSignal.any([prazo, interrupcao]);
  try {
    const resposta = await openPedido(pedido, sinal);
    const texto = await readTexto(resposta, tamanhoMaximo);
    return texto === undefined
      ? { ok: false, motivo: 'tamanho' }
      : { ok: true, status: resposta.statusCode ?? 0, corpo: parseJson(texto) };
  } catch {
    if (interrupcao?.aborted === true) {
      return { ok: false, motivo: 'interrompido' };
    }
    return { ok: false, motivo: prazo.aborted ? 'prazo' : 'rede' };
  }
};
