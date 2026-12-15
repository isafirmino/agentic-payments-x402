import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildUrlDeEntrada,
  buildUrlDeRetorno,
  buildUrlDeSaida,
  buildUrlDeSaidaPadrao,
  exchangeCodigo,
  processRetorno,
} from '../src/autenticacao/cognito.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import {
  consumeEstadoPendente,
  createSegredos,
  saveEstadoPendente,
} from '../src/autenticacao/pkce.js';
import type { ArmazenamentoDeSessao } from '../src/autenticacao/pkce.js';

const CONFIG = {
  urlDeLogin: 'https://exemplo.auth.us-east-1.amazoncognito.com',
  clientId: 'cliente12345678',
};

function createArmazenamentoEmMemoria(): ArmazenamentoDeSessao & {
  dados: Map<string, string>;
} {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
    removeItem: (chave) => {
      dados.delete(chave);
    },
  };
}

describe('PKCE e estado de login', () => {
  it('gera verificador, state e desafio S256 compatível com SHA-256', async () => {
    let chamada = 0;
    const segredos = await createSegredos((tamanho) => {
      chamada += 1;
      return new Uint8Array(tamanho).fill(chamada);
    });
    const esperado = createHash('sha256').update(segredos.verificador).digest('base64url');
    expect(segredos.desafio).toBe(esperado);
    expect(segredos.state).not.toBe(segredos.verificador);
  });

  it('salva e consome o estado removendo-o imediatamente do armazenamento', () => {
    const armazenamento = createArmazenamentoEmMemoria();
    const estado = {
      verificador: 'v'.repeat(43),
      state: 's'.repeat(43),
    };
    saveEstadoPendente(armazenamento, estado);
    expect(consumeEstadoPendente(armazenamento)).toEqual(estado);
    expect(armazenamento.dados.size).toBe(0);
    expect(consumeEstadoPendente(armazenamento)).toBeNull();
  });

  it('remove estado corrompido ao tentar consumir', () => {
    const armazenamento = createArmazenamentoEmMemoria();
    armazenamento.setItem('astra_autenticacao_pkce', '{invalido');
    expect(consumeEstadoPendente(armazenamento)).toBeNull();
    expect(armazenamento.dados.size).toBe(0);
  });
});

describe('URLs e troca de código no Cognito', () => {
  it('monta URLs de entrada, retorno e saída conforme o contrato do Cognito', async () => {
    const segredos = await createSegredos();
    const retorno = buildUrlDeRetorno('http://localhost:5173');
    const entrada = new URL(buildUrlDeEntrada(CONFIG, segredos, retorno));
    expect(retorno).toBe('http://localhost:5173/entrar');
    expect(buildUrlDeSaidaPadrao('http://localhost:5173')).toBe('http://localhost:5173/');
    expect(entrada.pathname).toBe('/oauth2/authorize');
    expect(entrada.searchParams.get('response_type')).toBe('code');
    expect(entrada.searchParams.get('client_id')).toBe(CONFIG.clientId);
    expect(entrada.searchParams.get('redirect_uri')).toBe(retorno);
    expect(entrada.searchParams.get('scope')).toBe('openid');
    expect(entrada.searchParams.get('state')).toBe(segredos.state);
    expect(entrada.searchParams.get('code_challenge')).toBe(segredos.desafio);
    expect(entrada.searchParams.get('code_challenge_method')).toBe('S256');

    const saida = new URL(buildUrlDeSaida(CONFIG, 'http://localhost:5173/'));
    expect(saida.pathname).toBe('/logout');
    expect(saida.searchParams.get('client_id')).toBe(CONFIG.clientId);
    expect(saida.searchParams.get('logout_uri')).toBe('http://localhost:5173/');
  });

  it('troca o código pelo access_token e descarta refresh_token e id_token', async () => {
    const enviar = vi.fn<FetchHttp>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'token-de-acesso',
          token_type: 'Bearer',
          refresh_token: 'nao-guardar',
          id_token: 'nao-guardar',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const resultado = await exchangeCodigo(enviar, {
      ...CONFIG,
      codigo: 'codigo-123',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(resultado).toEqual({ ok: true, token: 'token-de-acesso' });
    expect(enviar).toHaveBeenCalledTimes(1);
    const [urlChamada, initChamado] = enviar.mock.calls[0] ?? [];
    expect(urlChamada).toBe('https://exemplo.auth.us-east-1.amazoncognito.com/oauth2/token');
    expect(initChamado?.method).toBe('POST');
    expect(initChamado?.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    const corpoTexto = typeof initChamado?.body === 'string' ? initChamado.body : '';
    const corpoEnviado = new URLSearchParams(corpoTexto);
    expect(corpoEnviado.get('grant_type')).toBe('authorization_code');
    expect(corpoEnviado.get('client_id')).toBe(CONFIG.clientId);
    expect(corpoEnviado.get('code')).toBe('codigo-123');
    expect(corpoEnviado.get('code_verifier')).toBe('v'.repeat(43));
    expect(corpoEnviado.get('redirect_uri')).toBe('http://localhost:5173/entrar');
  });

  it('classifica falhas de rede, recusa 4xx e respostas inválidas', async () => {
    const falhaRede = vi.fn<FetchHttp>().mockRejectedValue(new Error('offline'));
    const rRede = await exchangeCodigo(falhaRede, {
      ...CONFIG,
      codigo: 'c',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(rRede.ok).toBe(false);
    if (!rRede.ok) expect(rRede.motivo).toBe('sem_resposta');

    const falha400 = vi.fn<FetchHttp>().mockResolvedValue(new Response('{}', { status: 400 }));
    const r400 = await exchangeCodigo(falha400, {
      ...CONFIG,
      codigo: 'c',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(r400.ok).toBe(false);
    if (!r400.ok) expect(r400.motivo).toBe('recusada');

    const falha500 = vi.fn<FetchHttp>().mockResolvedValue(new Response('{}', { status: 500 }));
    const r500 = await exchangeCodigo(falha500, {
      ...CONFIG,
      codigo: 'c',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(r500.ok).toBe(false);
    if (!r500.ok) expect(r500.motivo).toBe('invalida');

    const jsonQuebrado = vi
      .fn<FetchHttp>()
      .mockResolvedValue(new Response('nao-json', { status: 200 }));
    const rJson = await exchangeCodigo(jsonQuebrado, {
      ...CONFIG,
      codigo: 'c',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(rJson.ok).toBe(false);
    if (!rJson.ok) expect(rJson.motivo).toBe('invalida');

    const tipoErrado = vi
      .fn<FetchHttp>()
      .mockResolvedValue(
        new Response(JSON.stringify({ access_token: 'abc', token_type: 'Basic' }), { status: 200 }),
      );
    const rTipo = await exchangeCodigo(tipoErrado, {
      ...CONFIG,
      codigo: 'c',
      verificador: 'v'.repeat(43),
      urlDeRetorno: 'http://localhost:5173/entrar',
    });
    expect(rTipo.ok).toBe(false);
    if (!rTipo.ok) expect(rTipo.motivo).toBe('invalida');
  });

  it('recusa retorno sem estado, com state divergente, com error ou sem code', async () => {
    const enviar = vi.fn<FetchHttp>();
    const armazenamento = createArmazenamentoEmMemoria();
    const retorno = 'http://localhost:5173/entrar';

    const semEstado = await processRetorno(
      new URLSearchParams('code=abc&state=123'),
      armazenamento,
      enviar,
      CONFIG,
      retorno,
    );
    expect(semEstado.ok).toBe(false);
    if (!semEstado.ok) expect(semEstado.motivo).toBe('estado_invalido');

    const estado = { verificador: 'v'.repeat(43), state: 's'.repeat(43) };
    saveEstadoPendente(armazenamento, estado);
    const stateErrado = await processRetorno(
      new URLSearchParams('code=abc&state=outro'),
      armazenamento,
      enviar,
      CONFIG,
      retorno,
    );
    expect(stateErrado.ok).toBe(false);
    if (!stateErrado.ok) expect(stateErrado.motivo).toBe('estado_invalido');
    expect(armazenamento.dados.size).toBe(0);

    saveEstadoPendente(armazenamento, estado);
    const comErro = await processRetorno(
      new URLSearchParams(`error=access_denied&state=${estado.state}`),
      armazenamento,
      enviar,
      CONFIG,
      retorno,
    );
    expect(comErro.ok).toBe(false);
    if (!comErro.ok) expect(comErro.motivo).toBe('recusado');

    saveEstadoPendente(armazenamento, estado);
    const semCodigo = await processRetorno(
      new URLSearchParams(`state=${estado.state}`),
      armazenamento,
      enviar,
      CONFIG,
      retorno,
    );
    expect(semCodigo.ok).toBe(false);
    if (!semCodigo.ok) expect(semCodigo.motivo).toBe('recusado');

    saveEstadoPendente(armazenamento, estado);
    const codigoDuplicado = await processRetorno(
      new URLSearchParams(`code=a&code=b&state=${estado.state}`),
      armazenamento,
      enviar,
      CONFIG,
      retorno,
    );
    expect(codigoDuplicado.ok).toBe(false);
    if (!codigoDuplicado.ok) expect(codigoDuplicado.motivo).toBe('recusado');

    expect(enviar).not.toHaveBeenCalled();
  });
});
