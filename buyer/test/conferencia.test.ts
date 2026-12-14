import { describe, expect, it } from 'vitest';
import { reconcileReservas } from '../src/conferencia.js';
import { confirmReserva, createReserva, registerAutorizacao } from '../src/reserva.js';
import { createErroAws, createOrcamentoFalso } from './apoio.js';
import type { OrcamentoFalso } from './apoio.js';

const CARTEIRA = '0x7B80A5eFAcc0856e673BA262EA07F93adA14120B';
const HASH = `0x${'ab'.repeat(32)}` as const;
const CRIADA = new Date('2026-12-14T12:00:00Z');
const VALID_BEFORE = Math.floor(CRIADA.getTime() / 1000) + 300;
const DEPOIS_DO_PRAZO = new Date((VALID_BEFORE + 61) * 1000);

let contador = 0;

async function reservar(
  orcamento: OrcamentoFalso,
  { assinar = true, valor = 10_000n } = {},
): Promise<{ nonce: `0x${string}`; id: string }> {
  contador += 1;
  const nonce = `0x${contador.toString(16).padStart(64, '0')}` as const;
  const resultado = await createReserva(orcamento.dynamo, {
    tarefaId: orcamento.tarefaId,
    rota: 'agenda',
    valor,
    agora: CRIADA,
  });
  if (!resultado.ok) {
    throw new Error(resultado.erro);
  }
  if (assinar) {
    await registerAutorizacao(orcamento.dynamo, resultado.reserva, {
      nonce,
      validBefore: BigInt(VALID_BEFORE),
    });
  }
  return { nonce, id: resultado.reserva.id };
}

function conferir(orcamento: OrcamentoFalso, agora = DEPOIS_DO_PRAZO) {
  return reconcileReservas({
    dynamo: orcamento.dynamo,
    consulta: orcamento.consulta,
    carteira: CARTEIRA,
    tarefaId: orcamento.tarefaId,
    agora,
  });
}

function getEstados(orcamento: OrcamentoFalso): unknown[] {
  return orcamento.listReservas().map((item) => item.estado);
}

describe('reconcileReservas', () => {
  it('depois do prazo confirma a usada, com hash, e libera a não usada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const usada = await reservar(orcamento);
    await reservar(orcamento, { valor: 20_000n });
    orcamento.blockchain.usadas.set(usada.nonce, HASH);
    const resultado = await conferir(orcamento);
    expect(resultado).toEqual({
      ok: true,
      resumo: { confirmadas: 1, liberadas: 1, aguardando: 0, mantidas: 0, hashes: 1, avisos: [] },
    });
    expect(orcamento.getTarefa()).toMatchObject({
      disponivel: 40_000,
      reservado: 0,
      gastoConfirmado: 10_000,
    });
    const confirmada = orcamento.listReservas().find((item) => item.estado === 'confirmada');
    expect(confirmada).toMatchObject({ hash: HASH });
    expect(orcamento.blockchain.pedidosDeHash[0]).toMatchObject({
      desde: Math.floor(CRIADA.getTime() / 1000),
      ate: VALID_BEFORE,
    });
  });

  it('não consulta nem mexe em nada antes de validBefore + 60 s', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento);
    const resultado = await conferir(orcamento, new Date((VALID_BEFORE + 60) * 1000));
    expect(resultado.ok && resultado.resumo.aguardando).toBe(1);
    expect(orcamento.blockchain.consultas).toEqual([]);
    expect(getEstados(orcamento)).toEqual(['pendente']);
  });

  it('mantém a reserva quando o RPC falha, sem liberar', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { id } = await reservar(orcamento);
    orcamento.blockchain.falhaDoEstado = 'Falha ao consultar a Base Sepolia (TimeoutError).';
    const resultado = await conferir(orcamento);
    expect(resultado.ok && resultado.resumo).toMatchObject({
      mantidas: 1,
      liberadas: 0,
      avisos: [`Reserva ${id} mantida: Falha ao consultar a Base Sepolia (TimeoutError).`],
    });
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 10_000 });
  });

  it('confirma com o hash pendente quando a busca do hash falha, e grava depois', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce } = await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, HASH);
    orcamento.blockchain.falhaDoHash = 'Falha ao consultar a Base Sepolia (HttpRequestError).';
    const primeira = await conferir(orcamento);
    expect(primeira.ok && primeira.resumo).toMatchObject({ confirmadas: 1, hashes: 0 });
    expect(primeira.ok && primeira.resumo.avisos[0]).toMatch(/hash pendente/);
    orcamento.blockchain.falhaDoHash = undefined;
    const segunda = await conferir(orcamento);
    expect(segunda.ok && segunda.resumo).toMatchObject({ confirmadas: 0, hashes: 1 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'confirmada', hash: HASH });
  });

  it('avisa quando o log ainda não aparece para uma confirmada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce } = await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, undefined);
    const resultado = await conferir(orcamento);
    expect(resultado.ok && resultado.resumo.avisos[0]).toMatch(
      /log AuthorizationUsed ainda não foi encontrado/,
    );
  });

  it('libera a pendente sem nonce só depois de 10 minutos', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento, { assinar: false });
    const cedo = await conferir(orcamento, new Date(CRIADA.getTime() + 10 * 60 * 1000));
    expect(cedo.ok && cedo.resumo.aguardando).toBe(1);
    const tarde = await conferir(orcamento, new Date(CRIADA.getTime() + 10 * 60 * 1000 + 1));
    expect(tarde.ok && tarde.resumo.liberadas).toBe(1);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
  });

  it('ignora liberadas e confirmadas com hash, e é idempotente', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce } = await reservar(orcamento);
    await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, HASH);
    await conferir(orcamento);
    const consultas = orcamento.blockchain.consultas.length;
    const resultado = await conferir(orcamento);
    expect(resultado).toEqual({
      ok: true,
      resumo: { confirmadas: 0, liberadas: 0, aguardando: 0, mantidas: 0, hashes: 0, avisos: [] },
    });
    expect(orcamento.blockchain.consultas).toHaveLength(consultas);
  });

  it('avisa quando a transição falha e segue para as próximas', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento);
    orcamento.falhas.TransactWrite = createErroAws('AccessDeniedException');
    const resultado = await conferir(orcamento);
    expect(resultado.ok && resultado.resumo.avisos).toHaveLength(1);
    expect(resultado.ok && resultado.resumo.liberadas).toBe(0);
  });

  it('avisa quando a confirmação falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce } = await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, HASH);
    orcamento.falhas.TransactWrite = createErroAws('AccessDeniedException');
    const resultado = await conferir(orcamento);
    expect(resultado.ok && resultado.resumo).toMatchObject({ confirmadas: 0 });
    expect(resultado.ok && resultado.resumo.avisos).toHaveLength(1);
  });

  it('avisa quando a liberação da abandonada falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento, { assinar: false });
    orcamento.falhas.TransactWrite = createErroAws('AccessDeniedException');
    const resultado = await conferir(orcamento, new Date(CRIADA.getTime() + 60 * 60 * 1000));
    expect(resultado.ok && resultado.resumo.avisos).toHaveLength(1);
  });

  it('avisa sobre itens ilegíveis sem mexer neles', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.itens.set('x', { pk: `TAREFA#${orcamento.tarefaId}`, sk: 'RESERVA#lixo' });
    const resultado = await conferir(orcamento);
    expect(resultado.ok && resultado.resumo.avisos).toEqual([
      '1 reserva(s) com dados inválidos ficaram de fora da conferência.',
    ]);
  });

  it('devolve falha quando não consegue listar', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.falhas.Query = createErroAws('AccessDeniedException');
    expect((await conferir(orcamento)).ok).toBe(false);
  });

  it('não confirma duas vezes a reserva já confirmada pelo cliente', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce, id } = await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, HASH);
    await confirmReserva(orcamento.dynamo, {
      tarefaId: orcamento.tarefaId,
      id,
      rota: 'agenda',
      valor: 10_000n,
      nonce,
    });
    await conferir(orcamento);
    expect(orcamento.getTarefa()).toMatchObject({ gastoConfirmado: 10_000, reservado: 0 });
  });

  it('mantém a reserva quando a rede ainda não passou do prazo, mesmo com o relógio local adiantado', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento);
    orcamento.blockchain.instanteDaRede = VALID_BEFORE + 60;
    const resultado = await conferir(orcamento, new Date((VALID_BEFORE + 3600) * 1000));
    expect(resultado.ok && resultado.resumo).toMatchObject({ aguardando: 1, liberadas: 0 });
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 10_000 });
  });

  it('para de consultar a blockchain depois da primeira falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento);
    await reservar(orcamento);
    orcamento.blockchain.falhaDoEstado = 'Falha ao consultar a Base Sepolia (TimeoutError).';
    const resultado = await conferir(orcamento);
    expect(orcamento.blockchain.consultas).toHaveLength(1);
    expect(resultado.ok && resultado.resumo.mantidas).toBe(2);
    expect(resultado.ok && resultado.resumo.avisos[1]).toMatch(/mantida sem consulta/);
  });

  it('não busca hash quando pedido para não buscar', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { nonce } = await reservar(orcamento);
    orcamento.blockchain.usadas.set(nonce, HASH);
    const resultado = await reconcileReservas({
      dynamo: orcamento.dynamo,
      consulta: orcamento.consulta,
      carteira: CARTEIRA,
      tarefaId: orcamento.tarefaId,
      agora: DEPOIS_DO_PRAZO,
      buscarHashes: false,
    });
    expect(resultado.ok && resultado.resumo).toMatchObject({ confirmadas: 1, hashes: 0 });
    expect(orcamento.blockchain.pedidosDeHash).toEqual([]);
  });

  it('para de buscar hashes depois de uma falha do RPC', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    for (let vez = 0; vez < 2; vez += 1) {
      const { nonce, id } = await reservar(orcamento);
      await confirmReserva(orcamento.dynamo, {
        tarefaId: orcamento.tarefaId,
        id,
        rota: 'agenda',
        valor: 10_000n,
        nonce,
      });
    }
    orcamento.blockchain.falhaDoHash = 'Falha ao consultar a Base Sepolia (TimeoutError).';
    await conferir(orcamento);
    expect(orcamento.blockchain.pedidosDeHash).toHaveLength(1);
  });
});
