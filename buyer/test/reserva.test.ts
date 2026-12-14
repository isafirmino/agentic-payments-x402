import { describe, expect, it } from 'vitest';
import { NOME_DA_TABELA } from '../src/config.js';
import { createReserva, registerAutorizacao, releaseReserva } from '../src/reserva.js';
import type { Reserva } from '../src/reserva.js';
import { TAREFA_FALSA, createOrcamentoFalso } from './apoio.js';

const NONCE = `0x${'cd'.repeat(32)}` as const;
const AGORA = new Date('2026-12-14T12:00:00Z');

function createErro(nome: string): Error {
  const erro = new Error('arn:aws:dynamodb:us-east-1:123456789012:table/x');
  erro.name = nome;
  return erro;
}

async function reservar(orcamento = createOrcamentoFalso(), valor = 20_000n): Promise<Reserva> {
  const resultado = await createReserva(orcamento.dynamo, {
    tarefaId: orcamento.tarefaId,
    rota: 'mobilidade',
    valor,
    agora: AGORA,
  });
  if (!resultado.ok) {
    throw new Error(resultado.erro);
  }
  return resultado.reserva;
}

describe('createReserva', () => {
  it('reserva atomicamente: diminui o disponível e cria a reserva pendente', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    expect(reserva).toEqual({
      tarefaId: TAREFA_FALSA,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      rota: 'mobilidade',
      valor: 20_000n,
    });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 30_000, reservado: 20_000 });
    expect(orcamento.listReservas()).toEqual([
      expect.objectContaining({ rota: 'mobilidade', valor: 20_000, estado: 'pendente' }) as unknown,
    ]);
    const transacao = orcamento.comandos.find((c) => c.tipo === 'TransactWrite');
    expect(transacao?.entrada).toEqual({
      TransactItems: [
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: { pk: `TAREFA#${TAREFA_FALSA}`, sk: 'TAREFA' },
            UpdateExpression:
              'SET disponivel = disponivel - :valor, reservado = reservado + :valor',
            ConditionExpression: 'attribute_exists(pk) AND disponivel >= :valor',
            ExpressionAttributeValues: { ':valor': 20_000 },
          },
        },
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: { pk: `TAREFA#${TAREFA_FALSA}`, sk: `RESERVA#${reserva.id}` },
            UpdateExpression:
              'SET rota = :rota, valor = :valor, estado = :pendente, criadaEm = :criadaEm, expiraEm = :expiraEm',
            ConditionExpression: 'attribute_not_exists(pk)',
            ExpressionAttributeValues: {
              ':rota': 'mobilidade',
              ':valor': 20_000,
              ':pendente': 'pendente',
              ':criadaEm': '2026-12-14T12:00:00.000Z',
              ':expiraEm': Math.floor(AGORA.getTime() / 1000) + 90 * 86_400,
            },
          },
        },
      ],
    });
  });

  it('reserva exatamente o saldo que resta', async () => {
    const orcamento = createOrcamentoFalso(30_000);
    await reservar(orcamento, 30_000n);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 0, reservado: 30_000 });
  });

  it.each<[string, number, bigint, string, string]>([
    [
      'teto zero',
      0,
      10_000n,
      'compras_desativadas',
      'Compras desativadas nesta tarefa: o teto é zero.',
    ],
    [
      'saldo menor que o valor',
      30_000,
      30_001n,
      'saldo_insuficiente',
      'Saldo insuficiente na tarefa para esta compra.',
    ],
    [
      'valor zero',
      50_000,
      0n,
      'saldo_insuficiente',
      'Saldo insuficiente na tarefa para esta compra.',
    ],
  ])('recusa com %s sem transação', async (_caso, teto, valor, motivo, erro) => {
    const orcamento = createOrcamentoFalso(teto);
    expect(
      await createReserva(orcamento.dynamo, {
        tarefaId: orcamento.tarefaId,
        rota: 'agenda',
        valor,
      }),
    ).toEqual({ ok: false, motivo, erro });
    expect(orcamento.comandos.map((c) => c.tipo)).not.toContain('TransactWrite');
    expect(orcamento.listReservas()).toEqual([]);
  });

  it.each(['7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d', 'não é id'])(
    'recusa a tarefa %s como inexistente, sem criar item',
    async (tarefaId) => {
      const orcamento = createOrcamentoFalso();
      expect(
        await createReserva(orcamento.dynamo, { tarefaId, rota: 'agenda', valor: 10_000n }),
      ).toMatchObject({ ok: false, motivo: 'tarefa_inexistente' });
      expect(orcamento.comandos.map((c) => c.tipo)).not.toContain('TransactWrite');
      expect(orcamento.itens.size).toBe(1);
    },
  );

  it('recusa uma tarefa inconsistente', async () => {
    const orcamento = createOrcamentoFalso();
    orcamento.getTarefa().disponivel = 999_999;
    expect(
      await createReserva(orcamento.dynamo, {
        tarefaId: orcamento.tarefaId,
        rota: 'agenda',
        valor: 10_000n,
      }),
    ).toMatchObject({ ok: false, motivo: 'tarefa_inconsistente' });
  });

  it('dá o motivo certo quando outra compra leva o saldo entre a leitura e a transação', async () => {
    const orcamento = createOrcamentoFalso(30_000);
    orcamento.antesDaTransacao = () => {
      Object.assign(orcamento.getTarefa(), { disponivel: 0, reservado: 30_000 });
    };
    expect(
      await createReserva(orcamento.dynamo, {
        tarefaId: orcamento.tarefaId,
        rota: 'bilheteria',
        valor: 30_000n,
      }),
    ).toEqual({
      ok: false,
      motivo: 'saldo_insuficiente',
      erro: 'Saldo insuficiente na tarefa para esta compra.',
    });
    expect(orcamento.comandos.map((c) => c.tipo)).toEqual(['Get', 'TransactWrite', 'Get']);
  });

  it('repete a transação em conflito com outra operação e reserva', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.conflitos = 2;
    const resultado = await createReserva(orcamento.dynamo, {
      tarefaId: orcamento.tarefaId,
      rota: 'agenda',
      valor: 10_000n,
    });
    expect(resultado.ok).toBe(true);
    expect(orcamento.comandos.filter((c) => c.tipo === 'TransactWrite')).toHaveLength(3);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 40_000, reservado: 10_000 });
  });

  it('não diz que falta saldo quando o conflito persiste', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.conflitos = 3;
    expect(
      await createReserva(orcamento.dynamo, {
        tarefaId: orcamento.tarefaId,
        rota: 'agenda',
        valor: 10_000n,
      }),
    ).toEqual({
      ok: false,
      motivo: 'conflito',
      erro: 'Outra operação na mesma tarefa estava em andamento; tente a compra de novo.',
    });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
    expect(orcamento.listReservas()).toEqual([]);
  });

  it.each(['Get', 'TransactWrite'] as const)(
    'devolve falha de acesso em português quando o %s falha',
    async (tipo) => {
      const orcamento = createOrcamentoFalso();
      orcamento.falhas[tipo] = createErro('AccessDeniedException');
      expect(
        await createReserva(orcamento.dynamo, {
          tarefaId: orcamento.tarefaId,
          rota: 'agenda',
          valor: 10_000n,
        }),
      ).toEqual({
        ok: false,
        motivo: 'falha_de_acesso',
        erro: 'Sem permissão para acessar a tabela do orçamento.',
      });
    },
  );
});

describe('registerAutorizacao', () => {
  it('grava o nonce e o validBefore na reserva pendente', async () => {
    const orcamento = createOrcamentoFalso();
    const reserva = await reservar(orcamento);
    expect(
      await registerAutorizacao(orcamento.dynamo, reserva, {
        nonce: NONCE,
        validBefore: 1_797_213_291n,
      }),
    ).toEqual({ ok: true });
    expect(orcamento.listReservas()[0]).toMatchObject({ nonce: NONCE, validBefore: 1_797_213_291 });
    expect(orcamento.comandos.at(-1)?.entrada).toMatchObject({
      ConditionExpression:
        'attribute_exists(pk) AND estado = :pendente AND attribute_not_exists(nonce)',
    });
  });

  it('não sobrescreve um nonce já gravado', async () => {
    const orcamento = createOrcamentoFalso();
    const reserva = await reservar(orcamento);
    await registerAutorizacao(orcamento.dynamo, reserva, { nonce: NONCE, validBefore: 1n });
    expect(
      await registerAutorizacao(orcamento.dynamo, reserva, {
        nonce: `0x${'ef'.repeat(32)}`,
        validBefore: 2n,
      }),
    ).toEqual({
      ok: false,
      motivo: 'reserva_nao_pendente',
      erro: 'A reserva não está mais pendente; a compra não será assinada.',
    });
    expect(orcamento.listReservas()[0]).toMatchObject({ nonce: NONCE });
  });

  it('não grava numa reserva liberada', async () => {
    const orcamento = createOrcamentoFalso();
    const reserva = await reservar(orcamento);
    await releaseReserva(orcamento.dynamo, reserva);
    expect(
      (await registerAutorizacao(orcamento.dynamo, reserva, { nonce: NONCE, validBefore: 1n })).ok,
    ).toBe(false);
  });

  it('devolve falha de acesso em português', async () => {
    const orcamento = createOrcamentoFalso();
    const reserva = await reservar(orcamento);
    orcamento.falhas.Update = createErro('ExpiredTokenException');
    expect(
      await registerAutorizacao(orcamento.dynamo, reserva, { nonce: NONCE, validBefore: 1n }),
    ).toEqual({
      ok: false,
      motivo: 'falha_de_acesso',
      erro: 'A sessão AWS expirou: entre de novo com o SSO.',
    });
  });
});

describe('releaseReserva', () => {
  it('devolve o valor ao disponível e marca a reserva como liberada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    expect(await releaseReserva(orcamento.dynamo, reserva)).toEqual({ ok: true });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'liberada' });
  });

  it('não devolve em dobro quando é chamada duas vezes', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    await releaseReserva(orcamento.dynamo, reserva);
    expect(await releaseReserva(orcamento.dynamo, reserva)).toEqual({
      ok: false,
      motivo: 'reserva_nao_pendente',
      erro: 'A reserva já não estava no estado esperado; nada foi alterado.',
    });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
  });

  it('não devolve um valor diferente do reservado', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    expect((await releaseReserva(orcamento.dynamo, { ...reserva, valor: 30_000n })).ok).toBe(false);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 30_000, reservado: 20_000 });
  });

  it('devolve falha de acesso em português', async () => {
    const orcamento = createOrcamentoFalso();
    const reserva = await reservar(orcamento);
    orcamento.falhas.TransactWrite = createErro('AccessDeniedException');
    expect(await releaseReserva(orcamento.dynamo, reserva)).toEqual({
      ok: false,
      motivo: 'falha_de_acesso',
      erro: 'Sem permissão para acessar a tabela do orçamento.',
    });
  });

  it('repete a liberação em conflito e devolve uma vez', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    orcamento.conflitos = 2;
    expect(await releaseReserva(orcamento.dynamo, reserva)).toEqual({ ok: true });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
  });

  it('avisa o conflito persistente na liberação sem dizer que a reserva não estava pendente', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    orcamento.conflitos = 3;
    expect(await releaseReserva(orcamento.dynamo, reserva)).toMatchObject({
      ok: false,
      motivo: 'conflito',
    });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'pendente' });
  });
});
