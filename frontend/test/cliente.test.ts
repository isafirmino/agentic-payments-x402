import { describe, expect, it, vi } from 'vitest';
import { createClienteDaApi } from '../src/api/cliente.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

const RESUMO_JSON = {
  tarefaId: TAREFA_ID,
  teto: '50000',
  disponivel: '20000',
  reservado: '0',
  gastoConfirmado: '30000',
  compras: [
    {
      reservaId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      rota: 'bilheteria',
      valor: '30000',
      estado: 'confirmada',
      criadaEm: '2026-12-15T14:00:00.000Z',
      hash: `0x${'a'.repeat(64)}`,
    },
  ],
  avisos: [],
};

function createJsonResponse(corpo: unknown, status: number): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createClienteDaApi', () => {
  it('cria tarefa, consulta resumo e envia mensagem convertendo valores para bigint', async () => {
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse(RESUMO_JSON, 201))
      .mockResolvedValueOnce(createJsonResponse(RESUMO_JSON, 200))
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Sessão às **16h**.', resumo: RESUMO_JSON }, 200),
      );

    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-ok');

    const criada = await cliente.createTarefa('0,05');
    expect(criada.ok).toBe(true);
    if (criada.ok) {
      expect(criada.resumo.teto).toBe(50_000n);
      expect(criada.resumo.gastoConfirmado).toBe(30_000n);
    }

    const resumo = await cliente.getResumo(TAREFA_ID);
    expect(resumo.ok).toBe(true);

    const resposta = await cliente.sendMensagem(TAREFA_ID, 'Barco hoje?');
    expect(resposta.ok).toBe(true);
    if (resposta.ok) {
      expect(resposta.resposta.resposta).toBe('Sessão às **16h**.');
      expect(resposta.resposta.resumo?.disponivel).toBe(20_000n);
    }
  });

  it('classifica 401, 4xx recusado, 502 do agente e falhas incertas', async () => {
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(
        createJsonResponse(
          { erro: { tipo: 'nao_autenticado', motivo: 'token', mensagem: 'Sem login.' } },
          401,
        ),
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          { erro: { tipo: 'pedido_invalido', motivo: 'teto', mensagem: 'Teto inválido.' } },
          400,
        ),
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            erro: { tipo: 'agente', motivo: 'prazo', mensagem: 'Demorou demais.' },
            resumo: RESUMO_JSON,
          },
          502,
        ),
      )
      .mockResolvedValueOnce(new Response('erro', { status: 500 }))
      .mockRejectedValueOnce(new Error('rede'))
      .mockRejectedValueOnce(new DOMException('tempo', 'TimeoutError'));

    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-ok');

    const r401 = await cliente.createTarefa(undefined);
    expect(r401).toEqual({ ok: false, motivo: 'nao_autenticado' });

    const r400 = await cliente.createTarefa('9,99');
    expect(r400).toEqual({ ok: false, motivo: 'recusado', mensagem: 'Teto inválido.' });

    const r502 = await cliente.sendMensagem(TAREFA_ID, 'Oi');
    expect(r502.ok).toBe(false);
    if (!r502.ok && r502.motivo === 'agente') {
      expect(r502.emAndamento).toBe(true);
      expect(r502.resumo?.tarefaId).toBe(TAREFA_ID);
    }

    const r500 = await cliente.getResumo(TAREFA_ID);
    expect(r500.ok).toBe(false);
    if (!r500.ok) expect(r500.motivo).toBe('incerto');

    const rRede = await cliente.getResumo(TAREFA_ID);
    expect(rRede.ok).toBe(false);
    if (!rRede.ok) expect(rRede.motivo).toBe('incerto');

    const rPrazo = await cliente.sendMensagem(TAREFA_ID, 'Oi');
    expect(rPrazo.ok).toBe(false);
    if (!rPrazo.ok && rPrazo.motivo === 'incerto') {
      expect(rPrazo.mensagem).toContain('não respondeu a tempo');
    }
  });
});
