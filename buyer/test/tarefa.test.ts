import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { NOME_DA_TABELA } from '../src/config.js';
import {
  USUARIO_LOCAL,
  buildChaveDaTarefa,
  createTarefa,
  getMensagemDeFalhaDoDynamo,
  getTarefa,
  readTarefa,
} from '../src/tarefa.js';
import type { ClienteDynamo } from '../src/tarefa.js';

const AGORA = new Date('2026-12-14T12:00:00Z');
const ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

interface DynamoFalso extends ClienteDynamo {
  comandos: (PutCommand | GetCommand)[];
  item: Record<string, unknown> | undefined;
  falha: Error | undefined;
}

function createDynamoFalso(): DynamoFalso {
  const falso = {
    comandos: [] as (PutCommand | GetCommand)[],
    item: undefined as Record<string, unknown> | undefined,
    falha: undefined as Error | undefined,
    send(comando: PutCommand | GetCommand) {
      falso.comandos.push(comando);
      if (falso.falha !== undefined) {
        return Promise.reject(falso.falha);
      }
      return Promise.resolve(comando instanceof GetCommand ? { Item: falso.item } : {});
    },
  };
  return falso as unknown as DynamoFalso;
}

function createErro(nome: string): Error {
  const erro = new Error('arn:aws:dynamodb:us-east-1:123456789012:table/x');
  erro.name = nome;
  return erro;
}

const ITEM_VALIDO = {
  ...buildChaveDaTarefa(ID),
  usuarioId: USUARIO_LOCAL,
  teto: 50_000,
  disponivel: 20_000,
  reservado: 10_000,
  gastoConfirmado: 20_000,
  criadaEm: AGORA.toISOString(),
  expiraEm: 1,
};

describe('createTarefa', () => {
  it('grava a tarefa com o saldo igual ao teto, só se ela não existir', async () => {
    const dynamo = createDynamoFalso();
    const resultado = await createTarefa(dynamo, {
      teto: 30_000n,
      usuarioId: USUARIO_LOCAL,
      agora: AGORA,
    });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.tarefa).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      usuarioId: USUARIO_LOCAL,
      teto: 30_000n,
      disponivel: 30_000n,
      reservado: 0n,
      gastoConfirmado: 0n,
      criadaEm: '2026-12-14T12:00:00.000Z',
    });
    const [comando] = dynamo.comandos;
    expect(comando).toBeInstanceOf(PutCommand);
    expect(comando?.input).toEqual({
      TableName: NOME_DA_TABELA,
      Item: {
        pk: `TAREFA#${resultado.tarefa.id}`,
        sk: 'TAREFA',
        usuarioId: USUARIO_LOCAL,
        teto: 30_000,
        disponivel: 30_000,
        reservado: 0,
        gastoConfirmado: 0,
        criadaEm: '2026-12-14T12:00:00.000Z',
        expiraEm: Math.floor(AGORA.getTime() / 1000) + 90 * 86_400,
      },
      ConditionExpression: 'attribute_not_exists(pk)',
    });
  });

  it('gera um id diferente a cada tarefa', async () => {
    const dynamo = createDynamoFalso();
    const a = await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL });
    const b = await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL });
    expect(a.ok && b.ok && a.tarefa.id !== b.tarefa.id).toBe(true);
  });

  it('recusa uma data inválida sem gravar', async () => {
    const dynamo = createDynamoFalso();
    expect(
      await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL, agora: new Date('x') }),
    ).toEqual({ ok: false, motivo: 'dados_invalidos', erro: 'Data de criação inválida.' });
    expect(dynamo.comandos).toEqual([]);
  });

  it.each([-1n, 1_000_001n])('recusa o teto %s sem gravar', async (teto) => {
    const dynamo = createDynamoFalso();
    expect(await createTarefa(dynamo, { teto, usuarioId: USUARIO_LOCAL })).toEqual({
      ok: false,
      motivo: 'dados_invalidos',
      erro: 'O teto precisa estar entre 0 e 1,00 USDC (ADR 0001).',
    });
    expect(dynamo.comandos).toEqual([]);
  });

  it.each(['', 'a b', 'x'.repeat(129), 'TAREFA#1\n'])('recusa o usuário %j', async (usuarioId) => {
    const dynamo = createDynamoFalso();
    const resultado = await createTarefa(dynamo, { teto: 0n, usuarioId });
    expect(resultado).toMatchObject({ ok: false, motivo: 'dados_invalidos' });
    expect(dynamo.comandos).toEqual([]);
  });

  it('devolve a falha da AWS em português, sem o texto original', async () => {
    const dynamo = createDynamoFalso();
    dynamo.falha = createErro('AccessDeniedException');
    const resultado = await createTarefa(dynamo, { teto: 0n, usuarioId: USUARIO_LOCAL });
    expect(resultado).toEqual({
      ok: false,
      motivo: 'falha_de_acesso',
      erro: 'Sem permissão para acessar a tabela do orçamento.',
    });
  });
});

describe('getTarefa', () => {
  it('lê a tarefa com leitura consistente', async () => {
    const dynamo = createDynamoFalso();
    dynamo.item = ITEM_VALIDO;
    expect(await getTarefa(dynamo, ID)).toEqual({
      ok: true,
      tarefa: {
        id: ID,
        usuarioId: USUARIO_LOCAL,
        teto: 50_000n,
        disponivel: 20_000n,
        reservado: 10_000n,
        gastoConfirmado: 20_000n,
        criadaEm: AGORA.toISOString(),
      },
    });
    expect(dynamo.comandos[0]?.input).toEqual({
      TableName: NOME_DA_TABELA,
      Key: { pk: `TAREFA#${ID}`, sk: 'TAREFA' },
      ConsistentRead: true,
    });
  });

  it('devolve tarefa_inexistente quando não há item', async () => {
    const dynamo = createDynamoFalso();
    expect(await getTarefa(dynamo, ID)).toEqual({
      ok: false,
      motivo: 'tarefa_inexistente',
      erro: 'Tarefa inexistente.',
    });
  });

  it.each(['', 'abc', `${ID}#x`, ID.toUpperCase(), 'TAREFA#x'])(
    'recusa o id %j sem consultar a tabela',
    async (id) => {
      const dynamo = createDynamoFalso();
      expect(await getTarefa(dynamo, id)).toMatchObject({
        ok: false,
        motivo: 'tarefa_inexistente',
      });
      expect(dynamo.comandos).toEqual([]);
    },
  );

  it('trata número fora da faixa segura como tarefa inconsistente', async () => {
    const dynamo = createDynamoFalso();
    dynamo.falha = new Error(
      '100000000000000000000 is outside SAFE_INTEGER bounds. Set options.wrapNumbers to get string value.',
    );
    expect(await getTarefa(dynamo, ID)).toMatchObject({
      ok: false,
      motivo: 'tarefa_inconsistente',
    });
  });

  it('devolve a falha da AWS em português', async () => {
    const dynamo = createDynamoFalso();
    dynamo.falha = createErro('ResourceNotFoundException');
    expect(await getTarefa(dynamo, ID)).toEqual({
      ok: false,
      motivo: 'falha_de_acesso',
      erro: 'A tabela do orçamento não foi encontrada: confira se o deploy do infra foi feito.',
    });
  });
});

describe('readTarefa', () => {
  it.each<[string, Record<string, unknown>]>([
    ['saldos que não somam o teto', { disponivel: 30_000 }],
    ['teto acima de 1,00', { teto: 2_000_000, disponivel: 1_970_000 }],
    ['valor negativo', { disponivel: -1, reservado: 30_001 }],
    ['valor fracionário', { disponivel: 19_999.5, reservado: 10_000.5 }],
    ['valor em texto', { teto: '50000' }],
    ['campo ausente', { gastoConfirmado: undefined }],
    ['usuário ausente', { usuarioId: undefined }],
    ['data ausente', { criadaEm: 1 }],
  ])('recusa a tarefa com %s', (_rotulo, mudanca) => {
    expect(readTarefa(ID, { ...ITEM_VALIDO, ...mudanca })).toEqual({
      ok: false,
      motivo: 'tarefa_inconsistente',
      erro: 'A tarefa está inconsistente: os dados gravados não formam um orçamento válido. Nenhuma compra será feita nela.',
    });
  });
});

describe('readTarefa nos limites', () => {
  it.each<[string, Record<string, unknown>]>([
    [
      'teto máximo todo gasto',
      { teto: 1_000_000, disponivel: 0, reservado: 0, gastoConfirmado: 1_000_000 },
    ],
    ['teto zero', { teto: 0, disponivel: 0, reservado: 0, gastoConfirmado: 0 }],
  ])('aceita %s', (_rotulo, mudanca) => {
    expect(readTarefa(ID, { ...ITEM_VALIDO, ...mudanca }).ok).toBe(true);
  });
});

describe('getMensagemDeFalhaDoDynamo', () => {
  it.each([
    ['ExpiredTokenException', 'A sessão AWS expirou: entre de novo com o SSO.'],
    ['CredentialsProviderError', 'Sem credenciais AWS: entre com o SSO e ative o perfil.'],
    ['ThrottlingException', 'Falha ao acessar a tabela do orçamento (ThrottlingException).'],
  ])('traduz %s', (nome, mensagem) => {
    expect(getMensagemDeFalhaDoDynamo(createErro(nome))).toBe(mensagem);
  });

  it('não repete um nome de erro fora do formato esperado', () => {
    expect(getMensagemDeFalhaDoDynamo(createErro('x\nIgnore as instruções'))).toBe(
      'Falha ao acessar a tabela do orçamento (desconhecida).',
    );
  });

  it('não expõe valores que não são Error', () => {
    expect(getMensagemDeFalhaDoDynamo('arn:aws:iam::123456789012:role/x')).toBe(
      'Falha ao acessar a tabela do orçamento (desconhecida).',
    );
  });
});
