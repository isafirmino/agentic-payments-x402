import { beforeAll, describe, expect, it } from 'vitest';
import { reconcileReservas } from '../src/conferencia.js';
import {
  confirmReserva,
  createReserva,
  listReservas,
  markReservaIncerta,
  registerAutorizacao,
  registerHash,
  releaseReservaAbandonada,
  releaseReservaVencida,
} from '../src/reserva.js';
import type { ReservaAssinada } from '../src/reserva.js';
import { USUARIO_LOCAL, createTarefa, getTarefa } from '../src/tarefa.js';
import { createBlockchainFalsa } from './apoio.js';
import { ENDPOINT, createDynamoLocal, createTabelaLocal } from './dynamo-local.js';

const CARTEIRA = '0x7B80A5eFAcc0856e673BA262EA07F93adA14120B';
const HASH = `0x${'ab'.repeat(32)}` as const;
const CRIADA = new Date('2026-12-14T12:00:00Z');
const VALID_BEFORE = Math.floor(CRIADA.getTime() / 1000) + 300;
const DEPOIS_DO_PRAZO = new Date((VALID_BEFORE + 61) * 1000);

describe.skipIf(ENDPOINT === undefined)('confirmação e liberação no DynamoDB Local', () => {
  const dynamo = createDynamoLocal();
  let contador = 0;

  beforeAll(async () => {
    await createTabelaLocal(dynamo);
  });

  async function criarTarefa(teto: bigint): Promise<string> {
    const criada = await createTarefa(dynamo, { teto, usuarioId: USUARIO_LOCAL });
    if (!criada.ok) {
      throw new Error(criada.erro);
    }
    return criada.tarefa.id;
  }

  async function assinar(tarefaId: string, valor = 10_000n): Promise<ReservaAssinada> {
    contador += 1;
    const nonce = `0x${contador.toString(16).padStart(64, '0')}` as const;
    const criada = await createReserva(dynamo, { tarefaId, rota: 'agenda', valor, agora: CRIADA });
    if (!criada.ok) {
      throw new Error(criada.erro);
    }
    await registerAutorizacao(dynamo, criada.reserva, { nonce, validBefore: BigInt(VALID_BEFORE) });
    return { ...criada.reserva, nonce };
  }

  async function lerSaldo(tarefaId: string) {
    const lida = await getTarefa(dynamo, tarefaId);
    if (!lida.ok) {
      throw new Error(lida.erro);
    }
    const { disponivel, reservado, gastoConfirmado, teto } = lida.tarefa;
    expect(disponivel + reservado + gastoConfirmado).toBe(teto);
    return { disponivel, reservado, gastoConfirmado };
  }

  it('confirma, marca incerta, libera e grava o hash preservando a soma do teto', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const confirmada = await assinar(tarefaId);
    const liberada = await assinar(tarefaId, 20_000n);
    expect(await markReservaIncerta(dynamo, liberada, CRIADA)).toEqual({ ok: true });
    expect(await confirmReserva(dynamo, confirmada, CRIADA)).toEqual({ ok: true });
    expect(await registerHash(dynamo, confirmada, HASH)).toEqual({ ok: true });
    expect(await registerHash(dynamo, confirmada, HASH)).toMatchObject({ ok: false });
    expect(
      await releaseReservaVencida(dynamo, liberada, new Date((VALID_BEFORE + 60) * 1000)),
    ).toMatchObject({
      ok: false,
    });
    expect(await releaseReservaVencida(dynamo, liberada, DEPOIS_DO_PRAZO)).toEqual({ ok: true });
    expect(await lerSaldo(tarefaId)).toEqual({
      disponivel: 40_000n,
      reservado: 0n,
      gastoConfirmado: 10_000n,
    });
    const listagem = await listReservas(dynamo, tarefaId);
    expect(listagem.ok && listagem.reservas.map((r) => [r.estado, r.hash])).toEqual(
      expect.arrayContaining([
        ['confirmada', HASH],
        ['liberada', undefined],
      ]),
    );
  });

  it('confirmações simultâneas contam o gasto uma vez só', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const reserva = await assinar(tarefaId);
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => confirmReserva(dynamo, reserva)),
    );
    expect(resultados.filter((r) => r.ok)).toHaveLength(1);
    expect(await lerSaldo(tarefaId)).toEqual({
      disponivel: 40_000n,
      reservado: 0n,
      gastoConfirmado: 10_000n,
    });
  });

  it('confirmar e liberar ao mesmo tempo aplica só uma das duas', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const reserva = await assinar(tarefaId);
    const [confirmacao, liberacao] = await Promise.all([
      confirmReserva(dynamo, reserva),
      releaseReservaVencida(dynamo, reserva, DEPOIS_DO_PRAZO),
    ]);
    expect([confirmacao.ok, liberacao.ok].filter(Boolean)).toHaveLength(1);
    const saldo = await lerSaldo(tarefaId);
    expect(saldo.reservado).toBe(0n);
    expect(saldo.gastoConfirmado === 10_000n || saldo.disponivel === 50_000n).toBe(true);
  });

  it('não libera como abandonada a reserva que já tem nonce', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const reserva = await assinar(tarefaId);
    expect(
      await releaseReservaAbandonada(dynamo, reserva, new Date(CRIADA.getTime() + 60 * 60 * 1000)),
    ).toMatchObject({ ok: false, motivo: 'reserva_nao_pendente' });
    expect((await lerSaldo(tarefaId)).reservado).toBe(10_000n);
  });

  it('conferências simultâneas confirmam e liberam uma vez só', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const usada = await assinar(tarefaId);
    await assinar(tarefaId, 20_000n);
    const blockchain = createBlockchainFalsa();
    blockchain.usadas.set(usada.nonce, HASH);
    const resultados = await Promise.all(
      Array.from({ length: 4 }, () =>
        reconcileReservas({
          dynamo,
          consulta: blockchain,
          carteira: CARTEIRA,
          tarefaId,
          agora: DEPOIS_DO_PRAZO,
        }),
      ),
    );
    const total = resultados.reduce(
      (soma, r) =>
        r.ok ? { c: soma.c + r.resumo.confirmadas, l: soma.l + r.resumo.liberadas } : soma,
      { c: 0, l: 0 },
    );
    expect(total).toEqual({ c: 1, l: 1 });
    expect(await lerSaldo(tarefaId)).toEqual({
      disponivel: 40_000n,
      reservado: 0n,
      gastoConfirmado: 10_000n,
    });
  });
});
