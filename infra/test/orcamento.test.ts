import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { ACOES_DO_PAGAMENTO, ATRIBUTO_DE_EXPIRACAO, NOME_DA_TABELA } from '../lib/orcamento.js';
import { PAGADOR, buildStack } from './helpers.js';

interface Declaracao {
  Sid?: string;
  Effect: string;
  Action: string | string[];
  Resource: unknown;
  Condition?: unknown;
}

const { stack } = buildStack({ pagadorLocal: PAGADOR });
const template = Template.fromStack(stack);

function getTabela(): Record<string, unknown> {
  const tabelas = Object.values(template.findResources('AWS::DynamoDB::Table'));
  expect(tabelas).toHaveLength(1);
  return tabelas[0] as Record<string, unknown>;
}

function getDeclaracoesDaRole(): Declaracao[] {
  const politicas = Object.values(template.findResources('AWS::IAM::Policy')) as {
    Properties: { PolicyDocument: { Statement: Declaracao[] }; Roles: unknown[] };
  }[];
  expect(politicas).toHaveLength(1);
  const politica = politicas[0];
  expect(politica?.Properties.Roles).toEqual([
    { Ref: expect.stringMatching(/^CarteiraRolePagamento/) as unknown },
  ]);
  return politica?.Properties.PolicyDocument.Statement ?? [];
}

describe('tabela do orçamento', () => {
  it('tem nome fixo, chave pk/sk e cobrança sob demanda', () => {
    expect(getTabela().Properties).toMatchObject({
      TableName: NOME_DA_TABELA,
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: [
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  it('expira itens pelo TTL, sem point-in-time recovery e sem índices', () => {
    const propriedades = getTabela().Properties as Record<string, unknown>;
    expect(propriedades.TimeToLiveSpecification).toEqual({
      AttributeName: ATRIBUTO_DE_EXPIRACAO,
      Enabled: true,
    });
    expect(propriedades.PointInTimeRecoverySpecification).toEqual({
      PointInTimeRecoveryEnabled: false,
    });
    expect(propriedades.GlobalSecondaryIndexes).toBeUndefined();
    expect(propriedades.LocalSecondaryIndexes).toBeUndefined();
  });

  it('é apagada num cdk destroy', () => {
    expect(getTabela()).toMatchObject({
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
    });
  });

  it('marca a tabela com a tag do projeto', () => {
    expect((getTabela().Properties as Record<string, unknown>).Tags).toEqual([
      { Key: 'projeto', Value: 'agentic-payments-x402' },
    ]);
  });

  it('publica o nome da tabela', () => {
    const saidas = Object.values(template.toJSON().Outputs as Record<string, { Value: unknown }>);
    expect(saidas.map((s) => s.Value)).toContainEqual({
      Ref: expect.stringMatching(/^OrcamentoTabela/) as unknown,
    });
  });
});

describe('permissões da role de pagamento na tabela', () => {
  const declaracoes = getDeclaracoesDaRole();

  it('tem uma única declaração, só sobre a tabela, sem curinga', () => {
    expect(declaracoes).toEqual([
      {
        Sid: 'ReservarNoOrcamento',
        Effect: 'Allow',
        Action: ACOES_DO_PAGAMENTO,
        Resource: { 'Fn::GetAtt': [expect.stringMatching(/^OrcamentoTabela/), 'Arn'] },
      },
    ]);
  });

  it('lê e atualiza itens, sem PutItem, DeleteItem, Scan nem administração da tabela', () => {
    expect([...ACOES_DO_PAGAMENTO].sort()).toEqual([
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
    ]);
  });
});
