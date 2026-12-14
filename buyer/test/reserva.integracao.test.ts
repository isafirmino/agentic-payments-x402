import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { beforeAll, describe, expect, it } from 'vitest';
import { NOME_DA_TABELA } from '../src/config.js';
import { createReserva, registerAutorizacao, releaseReserva } from '../src/reserva.js';
import { USUARIO_LOCAL, createTarefa, getTarefa } from '../src/tarefa.js';
import { ENDPOINT, createDynamoLocal, createTabelaLocal } from './dynamo-local.js';

describe.skipIf(ENDPOINT === undefined)('reserva no DynamoDB Local', () => {
  const dynamo = createDynamoLocal();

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

  async function lerSaldo(tarefaId: string) {
    const lida = await getTarefa(dynamo, tarefaId);
    if (!lida.ok) {
      throw new Error(lida.erro);
    }
    return lida.tarefa;
  }

  it('compras simultâneas nunca passam do teto', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const resultados = await Promise.all(
      Array.from({ length: 10 }, () =>
        createReserva(dynamo, { tarefaId, rota: 'mobilidade', valor: 20_000n }),
      ),
    );
    const reservadas = resultados.filter((r) => r.ok);
    expect(reservadas).toHaveLength(2);
    expect(
      resultados.flatMap((r) => (r.ok ? [] : [r.motivo])).every((m) => m === 'saldo_insuficiente'),
    ).toBe(true);
    const tarefa = await lerSaldo(tarefaId);
    expect(tarefa).toMatchObject({ disponivel: 10_000n, reservado: 40_000n, gastoConfirmado: 0n });
    const { Items } = await dynamo.send(
      new QueryCommand({
        TableName: NOME_DA_TABELA,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :reserva)',
        ExpressionAttributeValues: { ':pk': `TAREFA#${tarefaId}`, ':reserva': 'RESERVA#' },
      }),
    );
    expect(Items).toHaveLength(2);
  });

  it('com teto 0,03 reserva a bilheteria e recusa a mobilidade', async () => {
    const tarefaId = await criarTarefa(30_000n);
    expect((await createReserva(dynamo, { tarefaId, rota: 'bilheteria', valor: 30_000n })).ok).toBe(
      true,
    );
    expect(
      await createReserva(dynamo, { tarefaId, rota: 'mobilidade', valor: 20_000n }),
    ).toMatchObject({
      ok: false,
      motivo: 'saldo_insuficiente',
    });
  });

  it('recusa com teto zero', async () => {
    const tarefaId = await criarTarefa(0n);
    expect(await createReserva(dynamo, { tarefaId, rota: 'agenda', valor: 10_000n })).toMatchObject(
      {
        ok: false,
        motivo: 'compras_desativadas',
      },
    );
  });

  it('não cria item numa tarefa inexistente', async () => {
    const tarefaId = '9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    expect(await createReserva(dynamo, { tarefaId, rota: 'agenda', valor: 10_000n })).toMatchObject(
      {
        ok: false,
        motivo: 'tarefa_inexistente',
      },
    );
    const { Items } = await dynamo.send(
      new QueryCommand({
        TableName: NOME_DA_TABELA,
        KeyConditionExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': `TAREFA#${tarefaId}` },
      }),
    );
    expect(Items).toEqual([]);
  });

  it('grava o nonce uma vez, libera uma vez e mantém a soma igual ao teto', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const reservada = await createReserva(dynamo, { tarefaId, rota: 'agenda', valor: 10_000n });
    if (!reservada.ok) throw new Error(reservada.erro);
    const { reserva } = reservada;
    const nonce = `0x${'12'.repeat(32)}` as const;
    expect(await registerAutorizacao(dynamo, reserva, { nonce, validBefore: 1n })).toEqual({
      ok: true,
    });
    expect((await registerAutorizacao(dynamo, reserva, { nonce, validBefore: 2n })).ok).toBe(false);

    const outra = await createReserva(dynamo, { tarefaId, rota: 'agenda', valor: 10_000n });
    if (!outra.ok) throw new Error(outra.erro);
    expect(await releaseReserva(dynamo, outra.reserva)).toEqual({ ok: true });
    expect((await releaseReserva(dynamo, outra.reserva)).ok).toBe(false);
    expect((await releaseReserva(dynamo, { ...reserva, valor: 30_000n })).ok).toBe(false);

    const tarefa = await lerSaldo(tarefaId);
    expect(tarefa).toMatchObject({ disponivel: 40_000n, reservado: 10_000n });
    expect(tarefa.disponivel + tarefa.reservado + tarefa.gastoConfirmado).toBe(tarefa.teto);
  });

  it('liberações simultâneas da mesma reserva devolvem uma vez só', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const reservada = await createReserva(dynamo, { tarefaId, rota: 'bilheteria', valor: 30_000n });
    if (!reservada.ok) throw new Error(reservada.erro);
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => releaseReserva(dynamo, reservada.reserva)),
    );
    expect(resultados.filter((r) => r.ok)).toHaveLength(1);
    expect(await lerSaldo(tarefaId)).toMatchObject({ disponivel: 50_000n, reservado: 0n });
  });

  it('não cria item ao gravar o nonce ou liberar uma reserva inexistente', async () => {
    const tarefaId = await criarTarefa(50_000n);
    const fantasma = {
      tarefaId,
      id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      rota: 'agenda' as const,
      valor: 10_000n,
    };
    expect(
      await registerAutorizacao(dynamo, fantasma, {
        nonce: `0x${'34'.repeat(32)}`,
        validBefore: 1n,
      }),
    ).toMatchObject({ ok: false, motivo: 'reserva_nao_pendente' });
    expect(await releaseReserva(dynamo, fantasma)).toMatchObject({
      ok: false,
      motivo: 'reserva_nao_pendente',
    });
    const { Items } = await dynamo.send(
      new QueryCommand({
        TableName: NOME_DA_TABELA,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :reserva)',
        ExpressionAttributeValues: { ':pk': `TAREFA#${tarefaId}`, ':reserva': 'RESERVA#' },
      }),
    );
    expect(Items).toEqual([]);
    expect(await lerSaldo(tarefaId)).toMatchObject({ disponivel: 50_000n, reservado: 0n });
  });
});
