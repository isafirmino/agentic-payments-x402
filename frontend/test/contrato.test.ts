import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createClienteDaApi } from '../src/api/cliente.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';

interface ExemploDoContrato {
  readonly nome: string;
  readonly pedido: {
    readonly metodo: 'GET' | 'POST';
    readonly caminho: string;
    readonly corpo?: Readonly<Record<string, string>>;
  };
  readonly resposta: {
    readonly status: number;
    readonly corpo: unknown;
  };
}

interface ArquivoDeContrato {
  readonly tarefaId: string;
  readonly exemplos: readonly ExemploDoContrato[];
}

const caminhoDoContrato = resolve(import.meta.dirname, '../../contrato/api.json');
const contrato = JSON.parse(readFileSync(caminhoDoContrato, 'utf-8')) as ArquivoDeContrato;

function findExemplo(nome: string): ExemploDoContrato {
  const encontrado = contrato.exemplos.find((exemplo) => exemplo.nome === nome);
  if (encontrado === undefined) {
    throw new Error(`Exemplo ausente em contrato/api.json: ${nome}`);
  }
  return encontrado;
}

function createRespostaDoExemplo(exemplo: ExemploDoContrato): Response {
  return new Response(JSON.stringify(exemplo.resposta.corpo), {
    status: exemplo.resposta.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const EXEMPLOS_COBERTOS = [
  'tarefa_criada',
  'tarefa_criada_com_teto_padrao',
  'teto_acima_do_maximo',
  'campo_a_mais',
  'sem_token',
  'resumo_da_tarefa',
  'tarefa_inexistente',
  'tarefa_de_outra_pessoa',
  'mensagem_respondida',
  'mensagem_com_resumo_gravado',
  'mensagem_com_campo_a_mais',
  'mensagem_com_falha_do_agente',
  'mensagem_com_prazo_vencido',
  'mensagem_com_conversa_ocupada',
  'passageiro_novo',
  'passageiro_sem_token',
  'reserva_criada',
  'reserva_de_oferta_inexistente',
  'cancelamento_de_reserva_inexistente',
] as const;

describe('Compatibilidade do cliente do frontend com contrato/api.json', () => {
  it('cobre integralmente todos os exemplos definidos em contrato/api.json', () => {
    expect([...EXEMPLOS_COBERTOS].sort()).toEqual(contrato.exemplos.map((e) => e.nome).sort());
  });

  it('interpreta os exemplos de POST /tarefas e envia o formato esperado', async () => {
    const criada = findExemplo('tarefa_criada');
    const padrao = findExemplo('tarefa_criada_com_teto_padrao');
    const acima = findExemplo('teto_acima_do_maximo');
    const campoExtra = findExemplo('campo_a_mais');
    const semToken = findExemplo('sem_token');

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createRespostaDoExemplo(criada))
      .mockResolvedValueOnce(createRespostaDoExemplo(padrao))
      .mockResolvedValueOnce(createRespostaDoExemplo(acima))
      .mockResolvedValueOnce(createRespostaDoExemplo(campoExtra))
      .mockResolvedValueOnce(createRespostaDoExemplo(semToken));

    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-teste');

    const r1 = await cliente.createTarefa('0,03');
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.resumo.teto).toBe(30_000n);
    expect(enviar.mock.calls[0]?.[0]).toBe(`http://127.0.0.1:3002${criada.pedido.caminho}`);
    expect(enviar.mock.calls[0]?.[1]?.method).toBe(criada.pedido.metodo);
    expect(enviar.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(criada.pedido.corpo));

    const r2 = await cliente.createTarefa(undefined);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.resumo.teto).toBe(50_000n);
    expect(enviar.mock.calls[1]?.[1]?.body).toBe(JSON.stringify(padrao.pedido.corpo));

    const r3 = await cliente.createTarefa('1,01');
    expect(r3).toEqual({
      ok: false,
      motivo: 'recusado',
      mensagem: 'Teto acima do máximo de 1,00 USDC por tarefa (ADR 0001).',
    });

    const r4 = await cliente.createTarefa('0,05');
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.motivo).toBe('recusado');

    const r5 = await cliente.createTarefa('0,05');
    expect(r5).toEqual({ ok: false, motivo: 'nao_autenticado' });
  });

  it('interpreta os exemplos de GET /tarefas/{id} e envia o caminho esperado', async () => {
    const resumo = findExemplo('resumo_da_tarefa');
    const inexistente = findExemplo('tarefa_inexistente');
    const deOutraPessoa = findExemplo('tarefa_de_outra_pessoa');

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createRespostaDoExemplo(resumo))
      .mockResolvedValueOnce(createRespostaDoExemplo(inexistente))
      .mockResolvedValueOnce(createRespostaDoExemplo(deOutraPessoa));

    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-teste');

    const r1 = await cliente.getResumo(contrato.tarefaId);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.resumo.gastoConfirmado).toBe(30_000n);
      expect(r1.resumo.disponivel).toBe(20_000n);
      expect(r1.resumo.compras).toHaveLength(1);
    }
    expect(enviar.mock.calls[0]?.[0]).toBe(`http://127.0.0.1:3002${resumo.pedido.caminho}`);
    expect(enviar.mock.calls[0]?.[1]?.method).toBe(resumo.pedido.metodo);

    const r2 = await cliente.getResumo('0b6f2c8e-1a2b-4c3d-8e4f-5a6b7c8d9e0f');
    const r3 = await cliente.getResumo('7c9e6679-7425-40de-944b-e07fc1f90ae7');
    expect(r2).toEqual(r3);
    expect(r2).toEqual({ ok: false, motivo: 'recusado', mensagem: 'Tarefa inexistente.' });
  });

  it('interpreta os exemplos de POST /tarefas/{id}/mensagens e envia o payload esperado', async () => {
    const respondida = findExemplo('mensagem_respondida');
    const gravado = findExemplo('mensagem_com_resumo_gravado');
    const campoExtra = findExemplo('mensagem_com_campo_a_mais');
    const falhaTurno = findExemplo('mensagem_com_falha_do_agente');
    const prazoVencido = findExemplo('mensagem_com_prazo_vencido');
    const ocupada = findExemplo('mensagem_com_conversa_ocupada');

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createRespostaDoExemplo(respondida))
      .mockResolvedValueOnce(createRespostaDoExemplo(gravado))
      .mockResolvedValueOnce(createRespostaDoExemplo(campoExtra))
      .mockResolvedValueOnce(createRespostaDoExemplo(falhaTurno))
      .mockResolvedValueOnce(createRespostaDoExemplo(prazoVencido))
      .mockResolvedValueOnce(createRespostaDoExemplo(ocupada));

    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-teste');

    const r1 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.resposta.resposta).toBe('Há vagas às 15h.');
      expect(r1.resposta.resumo?.compras[0]?.rota).toBe('bilheteria');
    }
    expect(enviar.mock.calls[0]?.[0]).toBe(`http://127.0.0.1:3002${respondida.pedido.caminho}`);
    expect(enviar.mock.calls[0]?.[1]?.method).toBe(respondida.pedido.metodo);
    expect(enviar.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(respondida.pedido.corpo));

    const r2 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.resposta.resumo?.avisos).toEqual(['Resumo sem conferência na blockchain agora.']);
    }

    const r3 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.motivo).toBe('recusado');

    const r4 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r4.ok).toBe(false);
    if (!r4.ok && r4.motivo === 'agente') {
      expect(r4.emAndamento).toBe(false);
      expect(r4.resumo?.gastoConfirmado).toBe(30_000n);
    }

    const r5 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r5.ok).toBe(false);
    if (!r5.ok && r5.motivo === 'agente') {
      expect(r5.emAndamento).toBe(true);
      expect(r5.resumo?.avisos).toContain('Resumo sem conferência na blockchain agora.');
    }

    const r6 = await cliente.sendMensagem(contrato.tarefaId, 'Somos 4, barco hoje?');
    expect(r6.ok).toBe(false);
    if (!r6.ok) expect(r6.motivo).toBe('recusado');
  });

  it('interpreta o saldo e as reservas e manda só o id da oferta', async () => {
    const criada = findExemplo('reserva_criada');
    const inexistente = findExemplo('cancelamento_de_reserva_inexistente');
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createRespostaDoExemplo(findExemplo('passageiro_novo')))
      .mockResolvedValueOnce(createRespostaDoExemplo(findExemplo('passageiro_sem_token')))
      .mockResolvedValueOnce(createRespostaDoExemplo(criada))
      .mockResolvedValueOnce(createRespostaDoExemplo(findExemplo('reserva_de_oferta_inexistente')))
      .mockResolvedValueOnce(createRespostaDoExemplo(inexistente));
    const cliente = createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'token-teste');
    const { ofertaId } = criada.pedido.corpo as { ofertaId: string };

    expect(await cliente.getPassageiro()).toEqual({
      ok: true,
      passageiro: { saldoCentavos: 100_000, reservas: [] },
    });
    expect(await cliente.getPassageiro()).toEqual({ ok: false, motivo: 'nao_autenticado' });
    expect(await cliente.createReserva(contrato.tarefaId, ofertaId)).toEqual({
      ok: true,
      passageiro: criada.resposta.corpo,
    });
    expect(enviar.mock.calls[2]?.[0]).toBe(`http://127.0.0.1:3002${criada.pedido.caminho}`);
    expect(enviar.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ ofertaId }));
    expect(await cliente.createReserva(contrato.tarefaId, ofertaId)).toMatchObject({
      motivo: 'recusado',
    });
    expect(await cliente.cancelReserva(ofertaId)).toMatchObject({ motivo: 'recusado' });
    expect(enviar.mock.calls[4]?.[0]).toBe(`http://127.0.0.1:3002${inexistente.pedido.caminho}`);
  });
});
