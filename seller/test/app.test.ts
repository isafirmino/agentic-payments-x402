import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createFacilitadorFalso } from './apoio.js';

const config = {
  payTo: '0x1111111111111111111111111111111111111111' as const,
  facilitatorUrl: 'https://x402.org/facilitator',
  porta: 3000,
};

function buildApp() {
  const linhas: string[] = [];
  const app = createApp({
    config,
    facilitador: createFacilitadorFalso(),
    escreverLog: (linha) => linhas.push(linha),
  });
  return { app, linhas };
}

describe('app', () => {
  it('responde a saúde sem pagamento', async () => {
    const { app } = buildApp();
    const resposta = await app.request('/saude');
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ status: 'ok' });
  });

  it('registra uma linha JSON por requisição', async () => {
    const { app, linhas } = buildApp();
    await app.request('/saude');
    expect(linhas).toHaveLength(1);
    const linha = JSON.parse(linhas[0] ?? '') as Record<string, unknown>;
    expect(linha).toMatchObject({ metodo: 'GET', rota: '/saude', status: 200 });
    expect(typeof linha.duracaoMs).toBe('number');
  });

  it('responde 404 com código estável para rota inexistente', async () => {
    const { app } = buildApp();
    const resposta = await app.request('/nao-existe');
    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({
      erro: { codigo: 'rota_inexistente', mensagem: 'Rota não encontrada.' },
    });
  });

  it('responde 500 sem expor detalhes quando uma rota falha', async () => {
    const { app, linhas } = buildApp();
    app.get('/falha', () => {
      throw new Error('detalhe interno');
    });
    const resposta = await app.request('/falha');
    expect(resposta.status).toBe(500);
    expect(JSON.stringify(await resposta.json())).not.toContain('detalhe interno');
    expect(JSON.parse(linhas[0] ?? '')).toEqual({
      rota: '/falha',
      falha: 'Error',
      detalhe: 'detalhe interno',
    });
  });

  it('usa console.log quando nenhum escritor de log é informado', async () => {
    const app = createApp({ config, facilitador: createFacilitadorFalso() });
    const resposta = await app.request('/saude');
    expect(resposta.status).toBe(200);
  });
});
