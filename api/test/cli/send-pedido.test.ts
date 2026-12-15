import type { RequestListener, Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { sendPedido } from '../../src/cli/send-pedido.js';
import { openServidor } from './apoio.js';

const servidores: Server[] = [];

async function openUrl(responder: RequestListener): Promise<string> {
  const { servidor, url } = await openServidor(responder);
  servidores.push(servidor);
  return url;
}

afterEach(() => {
  for (const servidor of servidores.splice(0)) {
    servidor.close();
    servidor.closeAllConnections();
  }
});

describe('sendPedido', () => {
  it('envia o corpo e lê o JSON', async () => {
    const url = await openUrl((pedido, resposta) => {
      const partes: Buffer[] = [];
      pedido.on('data', (parte: Buffer) => partes.push(parte));
      pedido.on('end', () => {
        resposta.writeHead(201).end(
          JSON.stringify({
            metodo: pedido.method,
            login: pedido.headers.authorization,
            corpo: Buffer.concat(partes).toString(),
          }),
        );
      });
    });
    expect(
      await sendPedido({
        metodo: 'POST',
        url,
        cabecalhos: { Authorization: 'Bearer x' },
        corpo: 'visão',
        prazoMs: 5000,
      }),
    ).toEqual({
      ok: true,
      status: 201,
      corpo: { metodo: 'POST', login: 'Bearer x', corpo: 'visão' },
    });
  });

  it('não segue redirecionamento nem quebra com corpo que não é JSON', async () => {
    const caminhos: (string | undefined)[] = [];
    const url = await openUrl((pedido, resposta) => {
      caminhos.push(pedido.url);
      resposta.writeHead(302, { Location: '/outro' }).end('<html>');
    });
    expect(await sendPedido({ metodo: 'GET', url, prazoMs: 5000 })).toEqual({
      ok: true,
      status: 302,
      corpo: undefined,
    });
    expect(caminhos).toEqual(['/']);
  });

  it('recusa resposta acima do limite', async () => {
    const url = await openUrl((_, resposta) => resposta.end('x'.repeat(200)));
    expect(await sendPedido({ metodo: 'GET', url, prazoMs: 5000, tamanhoMaximo: 100 })).toEqual({
      ok: false,
      motivo: 'tamanho',
    });
  });

  it('distingue prazo, interrupção e falha de rede', async () => {
    const parado = await openUrl(() => undefined);
    const caido = await openUrl((pedido) => pedido.socket.destroy());
    const cortado = await openUrl((_, resposta) => {
      resposta.writeHead(200, { 'Content-Length': '100' });
      resposta.write('{', () => resposta.destroy());
    });
    const trocado = await openUrl((pedido) => {
      pedido.socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n',
      );
    });
    const controle = new AbortController();
    const interrompido = sendPedido({
      metodo: 'GET',
      url: parado,
      prazoMs: 5000,
      interrupcao: controle.signal,
    });
    controle.abort();
    expect(await interrompido).toEqual({ ok: false, motivo: 'interrompido' });
    expect(await sendPedido({ metodo: 'GET', url: parado, prazoMs: 30 })).toEqual({
      ok: false,
      motivo: 'prazo',
    });
    expect(
      await sendPedido({
        metodo: 'GET',
        url: parado,
        prazoMs: 30,
        interrupcao: new AbortController().signal,
      }),
    ).toEqual({ ok: false, motivo: 'prazo' });
    for (const url of [caido, cortado, trocado]) {
      expect(await sendPedido({ metodo: 'GET', url, prazoMs: 5000 })).toEqual({
        ok: false,
        motivo: 'rede',
      });
    }
  });
});
