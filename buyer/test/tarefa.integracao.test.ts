import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { beforeAll, describe, expect, it } from 'vitest';
import { NOME_DA_TABELA } from '../src/config.js';
import { USUARIO_LOCAL, buildChaveDaTarefa, createTarefa, getTarefa } from '../src/tarefa.js';
import { ENDPOINT, createDynamoLocal, createTabelaLocal } from './dynamo-local.js';

if (ENDPOINT === undefined) {
  console.warn('DYNAMODB_ENDPOINT ausente: testes de integração com o DynamoDB Local pulados.');
}

describe.skipIf(ENDPOINT === undefined)('tarefa no DynamoDB Local', () => {
  const dynamo = createDynamoLocal();

  beforeAll(async () => {
    await createTabelaLocal(dynamo);
  });

  it('cria e lê a tarefa com os valores em unidades inteiras', async () => {
    const criada = await createTarefa(dynamo, { teto: 1_000_000n, usuarioId: USUARIO_LOCAL });
    expect(criada.ok).toBe(true);
    if (!criada.ok) return;
    expect(await getTarefa(dynamo, criada.tarefa.id)).toEqual(criada);
  });

  it('aceita teto zero', async () => {
    const criada = await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL });
    expect(criada.ok && (await getTarefa(dynamo, criada.tarefa.id))).toMatchObject({
      ok: true,
      tarefa: { teto: 0n, disponivel: 0n },
    });
  });

  it('não encontra uma tarefa que não foi criada', async () => {
    expect(await getTarefa(dynamo, '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e')).toMatchObject({
      ok: false,
      motivo: 'tarefa_inexistente',
    });
  });

  it('grava a expiração como número, para o TTL funcionar', async () => {
    const criada = await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL });
    expect(criada.ok).toBe(true);
    if (!criada.ok) return;
    const item = await dynamo.send(
      new GetCommand({ TableName: NOME_DA_TABELA, Key: buildChaveDaTarefa(criada.tarefa.id) }),
    );
    expect(typeof item.Item?.expiraEm).toBe('number');
  });

  it('recusa como inconsistente uma tarefa com número fora da faixa segura', async () => {
    const id = '7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d';
    await dynamo.send(
      new PutCommand({
        TableName: NOME_DA_TABELA,
        Item: {
          ...buildChaveDaTarefa(id),
          usuarioId: USUARIO_LOCAL,
          teto: 100_000_000_000_000_000_000n,
          disponivel: 0,
          reservado: 0,
          gastoConfirmado: 0,
          criadaEm: '2026-12-14T00:00:00.000Z',
        },
      }),
    );
    expect(await getTarefa(dynamo, id)).toMatchObject({
      ok: false,
      motivo: 'tarefa_inconsistente',
    });
  });
});
