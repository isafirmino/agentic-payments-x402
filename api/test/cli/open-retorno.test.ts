import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PORTA_DO_RETORNO, openRetorno } from '../../src/cli/open-retorno.js';
import type { Retorno } from '../../src/cli/open-retorno.js';
import { openServidor } from './apoio.js';

const STATE = 'state-esperado';
const abertos: Retorno[] = [];

async function openTeste(prazoMs?: number): Promise<Retorno> {
  const abertura = await openRetorno({
    state: STATE,
    porta: 0,
    ...(prazoMs === undefined ? {} : { prazoMs }),
  });
  if (!abertura.ok) {
    throw new Error(abertura.motivo);
  }
  abertos.push(abertura.retorno);
  return abertura.retorno;
}

function getStatusComHost(endereco: string, host: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    request(`${endereco}?code=abc&state=${STATE}`, { headers: { Host: host } }, (resposta) => {
      resposta.resume();
      resolve(resposta.statusCode);
    })
      .on('error', reject)
      .end();
  });
}

afterEach(() => {
  for (const retorno of abertos.splice(0)) {
    retorno.fechar();
  }
});

describe('openRetorno', () => {
  it('usa o endereço registrado no Cognito', () => {
    const infra = readFileSync(new URL('../../../infra/lib/acesso.ts', import.meta.url), 'utf8');
    expect(infra).toContain(
      `RETORNO_DA_CLI = 'http://127.0.0.1:${String(PORTA_DO_RETORNO)}/entrar'`,
    );
  });

  it('entrega o código, responde sem refletir nada e fecha o servidor', async () => {
    const retorno = await openTeste();
    const espera = retorno.esperar();
    const resposta = await fetch(`${retorno.endereco}?code=codigo-secreto&state=${STATE}`);
    const pagina = await resposta.text();
    expect(resposta.status).toBe(200);
    expect(pagina).toContain('Login recebido');
    expect(pagina).not.toContain('codigo-secreto');
    expect(pagina).not.toContain(STATE);
    expect(Object.fromEntries(resposta.headers)).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'content-security-policy': expect.stringContaining("default-src 'none'") as string,
    });
    expect(await espera).toEqual({ ok: true, codigo: 'codigo-secreto' });
    await expect(fetch(retorno.endereco)).rejects.toThrow();
  });

  it('ignora o que não é o retorno esperado e continua aberto', async () => {
    const retorno = await openTeste();
    const espera = retorno.esperar();
    const raiz = new URL('/', retorno.endereco).href;
    const ignorados: [string, number, RequestInit?][] = [
      [raiz, 404],
      [`${raiz}favicon.ico`, 404],
      [`${retorno.endereco}/outro?code=x&state=${STATE}`, 404],
      [`${retorno.endereco}?code=x&state=${STATE}`, 404, { method: 'POST' }],
      [retorno.endereco, 400],
      [`${retorno.endereco}?code=x`, 400],
      [`${retorno.endereco}?code=x&state=errado`, 400],
      [`${retorno.endereco}?error=access_denied&state=errado`, 400],
      [`${retorno.endereco}?error=access_denied`, 400],
      [`${retorno.endereco}?code=x&state=${STATE}&state=${STATE}`, 400],
      [`${retorno.endereco}?code=x&code=y&state=${STATE}`, 400],
      [`${retorno.endereco}?state=${STATE}`, 400],
    ];
    for (const [endereco, status, opcoes] of ignorados) {
      expect((await fetch(endereco, opcoes)).status).toBe(status);
    }
    expect(await getStatusComHost(retorno.endereco, 'exemplo.com')).toBe(404);
    await fetch(`${retorno.endereco}?code=certo&state=${STATE}`);
    expect(await espera).toEqual({ ok: true, codigo: 'certo' });
  });

  it('informa o erro do Cognito sem repetir o texto recebido', async () => {
    const retorno = await openTeste();
    const espera = retorno.esperar();
    const resposta = await fetch(
      `${retorno.endereco}?error=access_denied&error_description=%3Cb%3Etexto&state=${STATE}`,
    );
    expect(resposta.status).toBe(400);
    expect(await resposta.text()).not.toMatch(/access_denied|texto/);
    expect(await espera).toEqual({ ok: false, motivo: 'recusado' });
  });

  it('aceita um único código de dois retornos simultâneos', async () => {
    const retorno = await openTeste();
    const espera = retorno.esperar();
    const { host, port } = new URL(retorno.endereco);
    const conexoes = ['primeiro', 'segundo'].map((codigo) => {
      const conexao = connect(Number(port), '127.0.0.1');
      conexao.on('error', () => undefined);
      const partes: string[] = [];
      conexao.on('data', (parte) => partes.push(parte.toString()));
      return { codigo, conexao, partes };
    });
    await Promise.all(conexoes.map(({ conexao }) => once(conexao, 'connect')));
    const fim = Promise.all(
      conexoes.map(
        ({ conexao }) =>
          new Promise<void>((resolve) =>
            conexao.on('close', () => {
              resolve();
            }),
          ),
      ),
    );
    for (const { codigo, conexao } of conexoes) {
      conexao.write(`GET /entrar?code=${codigo}&state=${STATE} HTTP/1.1\r\nHost: ${host}\r\n\r\n`);
    }
    await fim;
    const respostas = conexoes.map(({ partes }) => partes.join(''));
    const resultado = await espera;
    expect(respostas.filter((texto) => texto.startsWith('HTTP/1.1 200'))).toHaveLength(1);
    expect(resultado).toEqual({
      ok: true,
      codigo: conexoes[respostas.findIndex((texto) => texto.startsWith('HTTP/1.1 200'))]?.codigo,
    });
  });

  it('desiste quando o prazo acaba e fecha o servidor', async () => {
    const retorno = await openTeste(30);
    expect(await retorno.esperar()).toEqual({ ok: false, motivo: 'prazo' });
    await expect(fetch(retorno.endereco)).rejects.toThrow();
  });

  it('só atende em 127.0.0.1', async () => {
    const { endereco } = await openTeste();
    await expect(fetch(endereco.replace('127.0.0.1', '127.0.0.2'))).rejects.toThrow();
  });

  it('cancela o relógio ao fechar, para o comando poder terminar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const retorno = await openTeste();
      expect(vi.getTimerCount()).toBe(1);
      retorno.fechar();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('avisa quando a porta está ocupada', async () => {
    const { servidor, porta } = await openServidor(() => undefined);
    expect(await openRetorno({ state: STATE, porta })).toEqual({
      ok: false,
      motivo: 'porta_ocupada',
    });
    servidor.close();
  });
});
