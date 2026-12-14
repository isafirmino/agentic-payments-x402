import { describe, expect, it } from 'vitest';
import {
  confirmReserva,
  createReserva,
  listReservas,
  markReservaIncerta,
  readReserva,
  registerAutorizacao,
  registerHash,
  releaseReservaAbandonada,
  releaseReservaVencida,
} from '../src/reserva.js';
import type { Reserva, ReservaAssinada } from '../src/reserva.js';
import { TAREFA_FALSA, createErroAws, createOrcamentoFalso } from './apoio.js';
import type { OrcamentoFalso } from './apoio.js';

const NONCE = `0x${'cd'.repeat(32)}` as const;
const OUTRO_NONCE = `0x${'ef'.repeat(32)}` as const;
const HASH = `0x${'ab'.repeat(32)}` as const;
const CRIADA = new Date('2026-12-14T12:00:00Z');
const VALID_BEFORE = Math.floor(CRIADA.getTime() / 1000) + 300;
const DEPOIS_DO_PRAZO = new Date((VALID_BEFORE + 61) * 1000);
const NO_PRAZO = new Date((VALID_BEFORE + 60) * 1000);

async function reservar(orcamento: OrcamentoFalso, valor = 20_000n): Promise<Reserva> {
  const resultado = await createReserva(orcamento.dynamo, {
    tarefaId: orcamento.tarefaId,
    rota: 'mobilidade',
    valor,
    agora: CRIADA,
  });
  if (!resultado.ok) {
    throw new Error(resultado.erro);
  }
  return resultado.reserva;
}

async function assinar(orcamento: OrcamentoFalso, valor = 20_000n): Promise<ReservaAssinada> {
  const reserva = await reservar(orcamento, valor);
  const registro = await registerAutorizacao(orcamento.dynamo, reserva, {
    nonce: NONCE,
    validBefore: BigInt(VALID_BEFORE),
  });
  if (!registro.ok) {
    throw new Error(registro.erro);
  }
  return { ...reserva, nonce: NONCE };
}

const NAO_ESPERADO = {
  ok: false,
  motivo: 'reserva_nao_pendente',
  erro: 'A reserva já não estava no estado esperado; nada foi alterado.',
};

describe('confirmReserva', () => {
  it.each([false, true])(
    'move o valor para o gasto confirmado (incerta antes: %s)',
    async (incerta) => {
      const orcamento = createOrcamentoFalso(50_000);
      const reserva = await assinar(orcamento);
      if (incerta) {
        await markReservaIncerta(orcamento.dynamo, reserva, CRIADA);
      }
      expect(await confirmReserva(orcamento.dynamo, reserva, DEPOIS_DO_PRAZO)).toEqual({
        ok: true,
      });
      expect(orcamento.getTarefa()).toMatchObject({
        disponivel: 30_000,
        reservado: 0,
        gastoConfirmado: 20_000,
      });
      expect(orcamento.listReservas()[0]).toMatchObject({
        estado: 'confirmada',
        atualizadaEm: DEPOIS_DO_PRAZO.toISOString(),
      });
    },
  );

  it('confirma uma vez só', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    await confirmReserva(orcamento.dynamo, reserva);
    expect(await confirmReserva(orcamento.dynamo, reserva)).toEqual(NAO_ESPERADO);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 0, gastoConfirmado: 20_000 });
  });

  it.each<[string, (reserva: ReservaAssinada) => ReservaAssinada]>([
    ['outro nonce', (reserva) => ({ ...reserva, nonce: OUTRO_NONCE })],
    ['outro valor', (reserva) => ({ ...reserva, valor: 10_000n })],
  ])('não confirma com %s', async (_caso, mudar) => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    expect(await confirmReserva(orcamento.dynamo, mudar(reserva))).toEqual(NAO_ESPERADO);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 20_000, gastoConfirmado: 0 });
  });

  it('não confirma reserva liberada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    await releaseReservaVencida(orcamento.dynamo, reserva, DEPOIS_DO_PRAZO);
    expect(await confirmReserva(orcamento.dynamo, reserva)).toEqual(NAO_ESPERADO);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, gastoConfirmado: 0 });
  });

  it('repete em conflito e confirma uma vez', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    orcamento.conflitos = 2;
    expect(await confirmReserva(orcamento.dynamo, reserva)).toEqual({ ok: true });
    expect(orcamento.getTarefa()).toMatchObject({ gastoConfirmado: 20_000 });
  });

  it('devolve conflito quando ele persiste', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    orcamento.conflitos = 5;
    expect(await confirmReserva(orcamento.dynamo, reserva)).toMatchObject({
      ok: false,
      motivo: 'conflito',
    });
  });

  it('devolve falha de acesso em português', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    orcamento.falhas.TransactWrite = createErroAws('AccessDeniedException');
    expect(await confirmReserva(orcamento.dynamo, reserva)).toMatchObject({
      ok: false,
      motivo: 'falha_de_acesso',
    });
  });
});

describe('markReservaIncerta', () => {
  it('marca a pendente assinada como incerta sem mexer no saldo', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    expect(await markReservaIncerta(orcamento.dynamo, reserva, CRIADA)).toEqual({ ok: true });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'incerta' });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 30_000, reservado: 20_000 });
  });

  it('não marca reserva sem nonce nem já confirmada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const semNonce = await reservar(orcamento, 10_000n);
    expect(await markReservaIncerta(orcamento.dynamo, { ...semNonce, nonce: NONCE })).toEqual(
      NAO_ESPERADO,
    );
    const assinada = await assinar(orcamento);
    await confirmReserva(orcamento.dynamo, assinada);
    expect(await markReservaIncerta(orcamento.dynamo, assinada)).toEqual(NAO_ESPERADO);
  });

  it('devolve falha de acesso sem repetir', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    orcamento.falhas.Update = createErroAws('AccessDeniedException');
    expect(await markReservaIncerta(orcamento.dynamo, reserva)).toMatchObject({
      motivo: 'falha_de_acesso',
    });
  });
});

describe('releaseReservaVencida', () => {
  it('libera depois de validBefore + 60 s e devolve o valor', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    await markReservaIncerta(orcamento.dynamo, reserva);
    expect(await releaseReservaVencida(orcamento.dynamo, reserva, DEPOIS_DO_PRAZO)).toEqual({
      ok: true,
    });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'liberada' });
  });

  it('não libera dentro do prazo, mesmo que alguém chame cedo demais', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    expect(await releaseReservaVencida(orcamento.dynamo, reserva, NO_PRAZO)).toEqual(NAO_ESPERADO);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 20_000 });
  });

  it('não libera reserva confirmada nem com outro nonce', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    expect(
      await releaseReservaVencida(
        orcamento.dynamo,
        { ...reserva, nonce: OUTRO_NONCE },
        DEPOIS_DO_PRAZO,
      ),
    ).toEqual(NAO_ESPERADO);
    await confirmReserva(orcamento.dynamo, reserva);
    expect(await releaseReservaVencida(orcamento.dynamo, reserva, DEPOIS_DO_PRAZO)).toEqual(
      NAO_ESPERADO,
    );
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 30_000, gastoConfirmado: 20_000 });
  });
});

describe('releaseReservaAbandonada', () => {
  it('libera a pendente sem nonce depois de 10 minutos', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    const depois = new Date(CRIADA.getTime() + 10 * 60 * 1000 + 1);
    expect(await releaseReservaAbandonada(orcamento.dynamo, reserva, depois)).toEqual({ ok: true });
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
  });

  it('não libera antes de 10 minutos', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await reservar(orcamento);
    const cedo = new Date(CRIADA.getTime() + 10 * 60 * 1000);
    expect(await releaseReservaAbandonada(orcamento.dynamo, reserva, cedo)).toEqual(NAO_ESPERADO);
  });

  it('não libera quando o nonce foi gravado depois da leitura', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    const depois = new Date(CRIADA.getTime() + 60 * 60 * 1000);
    expect(await releaseReservaAbandonada(orcamento.dynamo, reserva, depois)).toEqual(NAO_ESPERADO);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 20_000 });
  });
});

describe('registerHash', () => {
  it('grava o hash uma vez só, e só em reserva confirmada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const reserva = await assinar(orcamento);
    expect(await registerHash(orcamento.dynamo, reserva, HASH)).toEqual(NAO_ESPERADO);
    await confirmReserva(orcamento.dynamo, reserva);
    expect(await registerHash(orcamento.dynamo, reserva, HASH)).toEqual({ ok: true });
    expect(await registerHash(orcamento.dynamo, reserva, `0x${'00'.repeat(32)}`)).toEqual(
      NAO_ESPERADO,
    );
    expect(orcamento.listReservas()[0]).toMatchObject({ hash: HASH });
  });
});

describe('readReserva', () => {
  const ITEM = {
    sk: 'RESERVA#7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d',
    rota: 'agenda',
    valor: 10_000,
    estado: 'pendente',
    criadaEm: CRIADA.toISOString(),
  };

  it('lê uma reserva válida com os campos opcionais', () => {
    expect(
      readReserva(TAREFA_FALSA, { ...ITEM, nonce: NONCE, validBefore: VALID_BEFORE, hash: HASH }),
    ).toEqual({
      tarefaId: TAREFA_FALSA,
      id: '7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d',
      rota: 'agenda',
      valor: 10_000n,
      estado: 'pendente',
      criadaEm: CRIADA.toISOString(),
      nonce: NONCE,
      validBefore: VALID_BEFORE,
      hash: HASH,
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['sk fora do formato', { sk: 'TAREFA' }],
    ['rota desconhecida', { rota: 'hotel' }],
    ['valor zero', { valor: 0 }],
    ['valor fracionado', { valor: 1.5 }],
    ['estado desconhecido', { estado: 'paga' }],
    ['sem criadaEm', { criadaEm: undefined }],
    ['nonce inválido', { nonce: '0x12' }],
    ['validBefore em texto', { validBefore: '1' }],
    ['hash inválido', { hash: 'abc' }],
  ])('recusa item com %s', (_caso, mudanca) => {
    expect(readReserva(TAREFA_FALSA, { ...ITEM, ...mudanca })).toBeUndefined();
  });
});

describe('listReservas', () => {
  it('lista só as reservas da tarefa e conta as ilegíveis', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    await reservar(orcamento, 10_000n);
    orcamento.itens.set('x', { pk: `TAREFA#${TAREFA_FALSA}`, sk: 'RESERVA#lixo' });
    const resultado = await listReservas(orcamento.dynamo, TAREFA_FALSA);
    expect(resultado.ok && resultado.reservas.map((r) => r.valor)).toEqual([10_000n]);
    expect(resultado.ok && resultado.ilegiveis).toBe(1);
  });

  it('segue as páginas da consulta', async () => {
    const paginas = [{ Items: [], LastEvaluatedKey: { pk: 'a', sk: 'b' } }, { Items: [] }];
    const pedidos: unknown[] = [];
    const dynamo = {
      send: (comando: { input: unknown }) => {
        pedidos.push(comando.input);
        return Promise.resolve(paginas.shift());
      },
    } as unknown as OrcamentoFalso['dynamo'];
    expect(await listReservas(dynamo, TAREFA_FALSA)).toEqual({
      ok: true,
      reservas: [],
      ilegiveis: 0,
    });
    expect(pedidos[1]).toMatchObject({
      ExclusiveStartKey: { pk: 'a', sk: 'b' },
      ConsistentRead: true,
    });
  });

  it('devolve falha de acesso em português', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.falhas.Query = createErroAws('AccessDeniedException');
    const resultado = await listReservas(orcamento.dynamo, TAREFA_FALSA);
    expect(resultado.ok).toBe(false);
  });
});
