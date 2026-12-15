import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { NOME_DO_REPOSITORIO, NOME_DO_RUNTIME } from '../lib/agente.js';
import { NOME_DA_API } from '../lib/api.js';
import { NOME_DO_BUYER } from '../lib/buyer.js';
import { NOME_DA_ROLE } from '../lib/carteira.js';
import { NOME_DO_SELLER } from '../lib/seller.js';
import { CONTA, PAGADOR, PAY_TO, TAG, buildStack, createPacotesFalsos } from './helpers.js';

interface Declaracao {
  Sid?: string;
  Effect: string;
  Principal?: unknown;
  Action: string | string[];
  Resource?: unknown;
  Condition?: Record<string, Record<string, unknown>>;
}

type Propriedades = Record<string, unknown>;

const MODELO = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
const COMPLETA = { sellerPayTo: PAY_TO, tagAgente: TAG };

function buildArn(resto: string): unknown {
  return { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:${resto}`]] };
}

const ARN_DO_BUYER = buildArn(`lambda:us-east-1:${CONTA}:function:${NOME_DO_BUYER}`);

function getTemplate(opcoes: Parameters<typeof buildStack>[0] = COMPLETA): Template {
  return Template.fromStack(buildStack(opcoes).stack);
}

function findRecurso(template: Template, tipo: string, prefixo: string): [string, Propriedades] {
  const achados = Object.entries(template.findResources(tipo)).filter(([id]) =>
    id.startsWith(prefixo),
  );
  expect(achados).toHaveLength(1);
  const [id, recurso] = achados[0] as [string, { Properties: Propriedades }];
  return [id, recurso.Properties];
}

function getDeclaracoes(documento: unknown): Declaracao[] {
  return (documento as { Statement: Declaracao[] }).Statement;
}

function getPermissoes(template: Template, prefixo: string): Declaracao[] {
  return getDeclaracoes(findRecurso(template, 'AWS::IAM::Policy', prefixo)[1].PolicyDocument);
}

function getConfianca(template: Template, prefixo: string): Declaracao[] {
  return getDeclaracoes(
    findRecurso(template, 'AWS::IAM::Role', prefixo)[1].AssumeRolePolicyDocument,
  );
}

function listAcoes(declaracoes: Declaracao[]): string[] {
  return declaracoes
    .filter((d) => d.Effect === 'Allow')
    .flatMap((d) => d.Action)
    .sort();
}

describe('etapas do deploy', () => {
  it('sem contexto, cria só o repositório da imagem além da base', () => {
    const template = getTemplate({});
    template.resourceCountIs('AWS::ECR::Repository', 1);
    template.resourceCountIs('AWS::Lambda::Function', 0);
    template.resourceCountIs('AWS::BedrockAgentCore::Runtime', 0);
  });

  it('com sellerPayTo, cria o seller e o buyer', () => {
    const template = getTemplate({ sellerPayTo: PAY_TO });
    template.resourceCountIs('AWS::Lambda::Function', 2);
    template.resourceCountIs('AWS::BedrockAgentCore::Runtime', 0);
  });

  it('com a tag da imagem, cria também o agente e a API', () => {
    const template = getTemplate();
    template.resourceCountIs('AWS::Lambda::Function', 3);
    template.resourceCountIs('AWS::BedrockAgentCore::Runtime', 1);
  });

  it('mantém os ids dos recursos que já estão na conta', () => {
    const base = getTemplate({});
    const completa = getTemplate();
    for (const tipo of [
      'AWS::KMS::Key',
      'AWS::KMS::Alias',
      'AWS::DynamoDB::Table',
      'AWS::Cognito::UserPool',
      'AWS::Cognito::UserPoolClient',
      'AWS::ECR::Repository',
    ]) {
      expect(completa.findResources(tipo)).toEqual(base.findResources(tipo));
    }
    expect(Object.keys(base.findResources('AWS::KMS::Key'))).toEqual(['CarteiraChaveD02B8430']);
    expect(Object.keys(base.findResources('AWS::DynamoDB::Table'))).toEqual([
      'OrcamentoTabelaE90CAC79',
    ]);
  });

  it.each(['0x123', `0x${'0'.repeat(40)}`, `${PAY_TO} `, PAY_TO.replace('dEaD', 'DEaD'), 'eu'])(
    'recusa %s como sellerPayTo',
    (sellerPayTo) => {
      expect(() => buildStack({ sellerPayTo })).toThrow(/sellerPayTo deve ser um endereço EVM/);
    },
  );

  it.each(['', '-v1', 'v1:latest', 'a'.repeat(129)])('recusa "%s" como tagAgente', (tagAgente) => {
    expect(() => buildStack({ sellerPayTo: PAY_TO, tagAgente })).toThrow(/tagAgente deve ser/);
  });

  it('recusa a tag da imagem sem a carteira do seller', () => {
    expect(() => buildStack({ tagAgente: TAG })).toThrow(/tagAgente precisa de sellerPayTo/);
  });

  it('explica como gerar o bundle que falta', () => {
    const raizDosPacotes = createPacotesFalsos(['seller']);
    expect(() => buildStack({ sellerPayTo: PAY_TO, raizDosPacotes })).toThrow(
      /Falta o bundle de buyer\/: rode npm run bundles/,
    );
  });
});

describe('funções', () => {
  const template = getTemplate();

  it.each([
    ['Seller', NOME_DO_SELLER, 60, 'NONE', undefined],
    ['Buyer', NOME_DO_BUYER, 120, 'AWS_IAM', undefined],
    ['Api', NOME_DA_API, 300, 'NONE', 'RESPONSE_STREAM'],
  ])(
    '%s tem nome, prazo, logs de 7 dias e URL com o acesso certo',
    (id, nome, prazo, acesso, modo) => {
      expect(findRecurso(template, 'AWS::Lambda::Function', id)[1]).toMatchObject({
        FunctionName: nome,
        Runtime: 'nodejs24.x',
        Architectures: ['arm64'],
        Handler: 'index.handler',
        Timeout: prazo,
      });
      const endereco = findRecurso(template, 'AWS::Lambda::Url', id)[1];
      expect(endereco).toMatchObject({ AuthType: acesso });
      expect(endereco.InvokeMode).toBe(modo);
      expect(findRecurso(template, 'AWS::Logs::LogGroup', id)[1]).toMatchObject({
        LogGroupName: `/aws/lambda/${nome}`,
        RetentionInDays: 7,
      });
    },
  );

  it('abre ao público só o seller e a API, e só pela URL', () => {
    const permissoes = Object.entries(template.findResources('AWS::Lambda::Permission'));
    expect(permissoes).toHaveLength(4);
    for (const [id, { Properties }] of permissoes as [string, { Properties: Propriedades }][]) {
      expect(id).toMatch(/^(Seller|Api)/);
      expect(Properties.FunctionUrlAuthType ?? Properties.InvokedViaFunctionUrl).toBe(
        Properties.Action === 'lambda:InvokeFunctionUrl' ? 'NONE' : true,
      );
    }
  });

  it('entrega a cada função só a configuração dela', () => {
    const getVariaveis = (id: string): unknown =>
      (
        findRecurso(template, 'AWS::Lambda::Function', id)[1].Environment as {
          Variables: unknown;
        }
      ).Variables;
    const urlDoSeller = {
      'Fn::GetAtt': [expect.stringMatching(/^SellerFuncao/), 'FunctionUrl'],
    };
    expect(getVariaveis('Seller')).toEqual({ SELLER_PAY_TO: PAY_TO });
    expect(getVariaveis('Buyer')).toEqual({ SELLER_PAY_TO: PAY_TO, SELLER_URL: urlDoSeller });
    expect(getVariaveis('Api')).toEqual({
      COGNITO_USER_POOL_ID: { Ref: expect.stringMatching(/^AcessoUsuarios/) as unknown },
      COGNITO_CLIENT_ID: { Ref: expect.stringMatching(/^AcessoUsuariosAplicativo/) as unknown },
      AGENTE_RUNTIME_ARN: {
        'Fn::GetAtt': [expect.stringMatching(/^AgenteRuntime/), 'AgentRuntimeArn'],
      },
      ORIGEM_DO_FRONTEND: 'http://localhost:5173',
    });
  });
});

describe('role de pagamento na aplicação publicada', () => {
  it('sem pagador local, só a Lambda assume', () => {
    expect(getConfianca(getTemplate(), 'CarteiraRolePagamento')).toEqual([
      {
        Effect: 'Allow',
        Principal: { Service: 'lambda.amazonaws.com' },
        Action: 'sts:AssumeRole',
      },
    ]);
  });

  it('com pagador local, aceita também o login SSO informado', () => {
    const confianca = getConfianca(
      getTemplate({ ...COMPLETA, pagadorLocal: PAGADOR }),
      'CarteiraRolePagamento',
    );
    expect(confianca).toHaveLength(2);
    expect(confianca[0]?.Principal).toEqual({ Service: 'lambda.amazonaws.com' });
    expect(confianca[1]?.Condition).toEqual({ ArnLike: { 'aws:PrincipalArn': PAGADOR } });
  });

  it('é a role do buyer, e nenhuma outra função a usa', () => {
    const template = getTemplate();
    const roles = Object.entries(template.findResources('AWS::Lambda::Function'))
      .filter(([, recurso]) =>
        JSON.stringify((recurso as { Properties: Propriedades }).Properties.Role).includes(
          'CarteiraRolePagamento',
        ),
      )
      .map(([id]) => id);
    expect(roles).toEqual([expect.stringMatching(/^BuyerFuncao/)]);
    expect(findRecurso(template, 'AWS::IAM::Role', 'CarteiraRolePagamento')[1].RoleName).toBe(
      NOME_DA_ROLE,
    );
  });

  it.each([
    ['sem pagador local, nega quem não for a Lambda do buyer', undefined, undefined],
    [
      'com pagador local, nega só as outras Lambdas',
      PAGADOR,
      { 'lambda:SourceFunctionArn': 'false' },
    ],
  ])('%s', (_rotulo, pagadorLocal, nulo) => {
    const negadas = getPermissoes(
      getTemplate({ ...COMPLETA, ...(pagadorLocal && { pagadorLocal }) }),
      'CarteiraRolePagamento',
    ).filter((d) => d.Effect === 'Deny');
    expect(negadas).toHaveLength(1);
    expect(negadas[0]).toMatchObject({
      Action: 'kms:Sign',
      Resource: { 'Fn::GetAtt': [expect.stringMatching(/^CarteiraChave/), 'Arn'] },
    });
    expect(negadas[0]?.Condition).toEqual({
      ArnNotEquals: { 'lambda:SourceFunctionArn': ARN_DO_BUYER },
      ...(nulo && { Null: nulo }),
    });
  });
});

describe('menor privilégio', () => {
  const template = getTemplate();

  it('o seller só escreve os próprios logs', () => {
    expect(listAcoes(getPermissoes(template, 'SellerRole'))).toEqual([
      'logs:CreateLogStream',
      'logs:PutLogEvents',
    ]);
  });

  it('a API cria e lê tarefas e chama o runtime, sem KMS nem UpdateItem', () => {
    expect(listAcoes(getPermissoes(template, 'ApiRole'))).toEqual([
      'bedrock-agentcore:InvokeAgentRuntime',
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      'logs:CreateLogStream',
      'logs:PutLogEvents',
    ]);
  });

  it('o agente não alcança KMS, DynamoDB nem STS', () => {
    const acoes = listAcoes(getPermissoes(template, 'AgenteRole'));
    expect(acoes.filter((acao) => /^(kms|dynamodb|sts|iam):|\*/.test(acao))).toEqual([]);
    expect(acoes).toEqual([
      'bedrock:InvokeModel',
      'bedrock:InvokeModel',
      'bedrock:InvokeModelWithResponseStream',
      'bedrock:InvokeModelWithResponseStream',
      'ecr:BatchCheckLayerAvailability',
      'ecr:BatchGetImage',
      'ecr:GetAuthorizationToken',
      'ecr:GetDownloadUrlForLayer',
      'lambda:InvokeFunction',
      'lambda:InvokeFunctionUrl',
      'logs:CreateLogGroup',
      'logs:CreateLogStream',
      'logs:DescribeLogGroups',
      'logs:DescribeLogStreams',
      'logs:PutLogEvents',
    ]);
  });

  it('o agente invoca só o Claude Haiku 4.5, pelo perfil de inferência dos EUA', () => {
    const perfil = buildArn(`bedrock:us-east-1:${CONTA}:inference-profile/${MODELO}`);
    const doModelo = getPermissoes(template, 'AgenteRole').filter((d) =>
      [d.Action].flat().includes('bedrock:InvokeModel'),
    );
    expect(doModelo.map((d) => [d.Resource, d.Condition])).toEqual([
      [perfil, undefined],
      [
        ['us-east-1', 'us-east-2', 'us-west-2'].map((regiao) =>
          buildArn(`bedrock:${regiao}::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0`),
        ),
        { StringEquals: { 'bedrock:InferenceProfileArn': perfil } },
      ],
    ]);
  });

  it('o agente escreve só nos logs do próprio runtime', () => {
    const grupo = `logs:us-east-1:${CONTA}:log-group:/aws/bedrock-agentcore/runtimes/agentic_payments_agente-*`;
    const dosLogs = getPermissoes(template, 'AgenteRole').filter((d) =>
      [d.Action].flat().some((acao) => acao.startsWith('logs:')),
    );
    expect(dosLogs.map((d) => [d.Sid, d.Resource])).toEqual([
      ['PrepararOsLogs', buildArn(grupo)],
      ['ListarGruposDeLogs', buildArn(`logs:us-east-1:${CONTA}:log-group:*`)],
      ['EscreverOsLogs', buildArn(`${grupo}:log-stream:*`)],
    ]);
  });

  it('a API alcança só a tabela do orçamento e o runtime do agente', () => {
    const runtime = {
      'Fn::GetAtt': [expect.stringMatching(/^AgenteRuntime/) as unknown, 'AgentRuntimeArn'],
    };
    const recursos = getPermissoes(template, 'ApiRole')
      .filter((d) => d.Sid !== undefined)
      .map((d) => [d.Sid, d.Resource]);
    expect(recursos).toEqual([
      ['CriarELerTarefas', { 'Fn::GetAtt': ['OrcamentoTabelaE90CAC79', 'Arn'] }],
      ['ChamarOAgente', [runtime, { 'Fn::Join': ['', [runtime, '/runtime-endpoint/DEFAULT']] }]],
    ]);
  });

  it('o agente chama só o buyer, e só pela URL', () => {
    const chamadas = getPermissoes(template, 'AgenteRole').filter((d) =>
      String(d.Action).startsWith('lambda:'),
    );
    for (const chamada of chamadas) {
      expect(chamada.Resource).toEqual({
        'Fn::GetAtt': [expect.stringMatching(/^BuyerFuncao/), 'Arn'],
      });
    }
    expect(chamadas.map((d) => d.Condition)).toEqual([
      { StringEquals: { 'lambda:FunctionUrlAuthType': 'AWS_IAM' } },
      { Bool: { 'lambda:InvokedViaFunctionUrl': true } },
    ]);
  });

  it('só o AgentCore desta conta assume a role do agente', () => {
    expect(getConfianca(template, 'AgenteRole')).toEqual([
      {
        Effect: 'Allow',
        Principal: { Service: 'bedrock-agentcore.amazonaws.com' },
        Action: 'sts:AssumeRole',
        Condition: {
          StringEquals: { 'aws:SourceAccount': CONTA },
          ArnLike: { 'aws:SourceArn': buildArn(`bedrock-agentcore:us-east-1:${CONTA}:*`) },
        },
      },
    ]);
  });
});

describe('agente', () => {
  const template = getTemplate();

  it('roda a imagem da tag informada e conhece só o seller e o buyer', () => {
    const [, propriedades] = findRecurso(template, 'AWS::BedrockAgentCore::Runtime', 'Agente');
    expect(propriedades).toMatchObject({
      AgentRuntimeName: NOME_DO_RUNTIME,
      NetworkConfiguration: { NetworkMode: 'PUBLIC' },
      ProtocolConfiguration: 'HTTP',
      EnvironmentVariables: {
        MODEL_ID: MODELO,
        SELLER_URL: { 'Fn::GetAtt': [expect.stringMatching(/^SellerFuncao/), 'FunctionUrl'] },
        BUYER_URL: { 'Fn::GetAtt': [expect.stringMatching(/^BuyerFuncao/), 'FunctionUrl'] },
      },
    });
    expect(JSON.stringify(propriedades.AgentRuntimeArtifact)).toContain(`:${TAG}`);
  });

  it('só é criado depois das permissões da role', () => {
    const [runtime] = Object.values(template.findResources('AWS::BedrockAgentCore::Runtime'));
    expect((runtime as { DependsOn: string[] }).DependsOn).toEqual(
      expect.arrayContaining([expect.stringMatching(/^AgenteRoleDefaultPolicy/)]),
    );
  });

  it('guarda a imagem num repositório imutável, apagado com a stack', () => {
    const [repositorio] = Object.values(template.findResources('AWS::ECR::Repository'));
    expect(repositorio).toMatchObject({
      DeletionPolicy: 'Delete',
      Properties: {
        RepositoryName: NOME_DO_REPOSITORIO,
        ImageTagMutability: 'IMMUTABLE',
        EmptyOnDelete: true,
      },
    });
  });
});
