import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { ALIAS_DA_CHAVE, JANELA_DE_EXCLUSAO_DIAS, NOME_DA_ROLE } from '../lib/carteira.js';
import { CONTA, PAGADOR, RAIZ_DA_CONTA, buildStack } from './helpers.js';

interface Declaracao {
  Sid?: string;
  Effect: string;
  Principal?: unknown;
  Action: string | string[];
  Condition?: Record<string, Record<string, unknown>>;
}

function getTemplate(pagadorLocal?: string): Template {
  const { stack } = buildStack(pagadorLocal === undefined ? {} : { pagadorLocal });
  return Template.fromStack(stack);
}

function getRecurso(template: Template, tipo: string): Record<string, unknown> {
  const recursos = Object.values(template.findResources(tipo));
  expect(recursos).toHaveLength(1);
  return recursos[0] as Record<string, unknown>;
}

function getPropriedades(template: Template, tipo: string): Record<string, unknown> {
  return getRecurso(template, tipo).Properties as Record<string, unknown>;
}

function getDeclaracoes(documento: unknown): Declaracao[] {
  return (documento as { Statement: Declaracao[] }).Statement;
}

function listAcoes(declaracao: Declaracao): string[] {
  return typeof declaracao.Action === 'string' ? [declaracao.Action] : declaracao.Action;
}

const REF_DA_ROLE = { 'Fn::GetAtt': [expect.stringMatching(/^CarteiraRolePagamento/), 'Arn'] };

describe('chave da carteira', () => {
  const template = getTemplate(PAGADOR);
  const chave = getRecurso(template, 'AWS::KMS::Key');
  const propriedades = chave.Properties as Record<string, unknown>;
  const declaracoes = getDeclaracoes(propriedades.KeyPolicy);

  it('é secp256k1 de assinatura, retida e com janela de exclusão de 7 dias', () => {
    expect(propriedades).toMatchObject({
      KeySpec: 'ECC_SECG_P256K1',
      KeyUsage: 'SIGN_VERIFY',
      PendingWindowInDays: JANELA_DE_EXCLUSAO_DIAS,
    });
    expect(propriedades.EnableKeyRotation).toBeUndefined();
    expect(chave).toMatchObject({ DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
  });

  it('tem o alias da carteira', () => {
    expect(getPropriedades(template, 'AWS::KMS::Alias')).toMatchObject({
      AliasName: ALIAS_DA_CHAVE,
    });
  });

  it('tem exatamente as três declarações da key policy', () => {
    expect(declaracoes.map((d) => d.Sid)).toEqual([
      'AdministrarSemAssinar',
      'AssinarPelaRolePagamento',
      'NegarAssinaturaForaDaRole',
    ]);
  });

  it('dá à própria conta só administração, sem curinga, sem grants e sem assinar', () => {
    expect(declaracoes[0]).toEqual({
      Sid: 'AdministrarSemAssinar',
      Effect: 'Allow',
      Principal: RAIZ_DA_CONTA,
      Action: [
        'kms:CancelKeyDeletion',
        'kms:CreateAlias',
        'kms:DeleteAlias',
        'kms:DescribeKey',
        'kms:DisableKey',
        'kms:EnableKey',
        'kms:GetKeyPolicy',
        'kms:GetKeyRotationStatus',
        'kms:GetPublicKey',
        'kms:ListGrants',
        'kms:ListKeyPolicies',
        'kms:ListResourceTags',
        'kms:PutKeyPolicy',
        'kms:RevokeGrant',
        'kms:ScheduleKeyDeletion',
        'kms:TagResource',
        'kms:UntagResource',
        'kms:UpdateAlias',
        'kms:UpdateKeyDescription',
      ],
      Resource: '*',
    });
  });

  it('permite assinar só à role de pagamento', () => {
    const permitidas = declaracoes.filter((d) => d.Effect === 'Allow');
    const comSign = permitidas.filter((d) => listAcoes(d).some((a) => /Sign|\*/.test(a)));
    expect(comSign).toHaveLength(1);
    expect(comSign[0]).toEqual({
      Sid: 'AssinarPelaRolePagamento',
      Effect: 'Allow',
      Principal: { AWS: REF_DA_ROLE },
      Action: ['kms:Sign', 'kms:GetPublicKey'],
      Resource: '*',
    });
  });

  it('nega kms:Sign a qualquer principal que não seja a role', () => {
    expect(declaracoes[2]).toEqual({
      Sid: 'NegarAssinaturaForaDaRole',
      Effect: 'Deny',
      Principal: { AWS: '*' },
      Action: 'kms:Sign',
      Resource: '*',
      Condition: { ArnNotEquals: { 'aws:PrincipalArn': REF_DA_ROLE } },
    });
  });

  it('publica o id da chave e o ARN da role', () => {
    const saidas = Object.values(template.toJSON().Outputs as Record<string, { Value: unknown }>);
    const refDaChave: unknown = expect.stringMatching(/^CarteiraChave/);
    expect(saidas.map((s) => s.Value)).toEqual([{ Ref: refDaChave }, REF_DA_ROLE]);
  });

  it.each(['AWS::KMS::Key', 'AWS::IAM::Role'])('marca %s com a tag do projeto', (tipo) => {
    expect(getPropriedades(template, tipo).Tags).toEqual([
      { Key: 'projeto', Value: 'agentic-payments-x402' },
    ]);
  });
});

const PREFIXO_SSO = `arn:aws:iam::${CONTA}:role/aws-reserved/sso.amazonaws.com/`;

describe('role de pagamento', () => {
  it('tem nome fixo, sem permissões próprias e sessão de no máximo 1 hora', () => {
    const template = getTemplate(PAGADOR);
    expect(getPropriedades(template, 'AWS::IAM::Role')).toMatchObject({
      RoleName: NOME_DA_ROLE,
      MaxSessionDuration: 3600,
    });
    expect(template.findResources('AWS::IAM::Policy')).toEqual({});
    expect(getPropriedades(template, 'AWS::IAM::Role').ManagedPolicyArns).toBeUndefined();
  });

  it('confia só no login SSO informado por contexto', () => {
    const confianca = getDeclaracoes(
      getPropriedades(getTemplate(PAGADOR), 'AWS::IAM::Role').AssumeRolePolicyDocument,
    );
    expect(confianca).toEqual([
      {
        Effect: 'Allow',
        Principal: RAIZ_DA_CONTA,
        Action: 'sts:AssumeRole',
        Condition: { ArnLike: { 'aws:PrincipalArn': PAGADOR } },
      },
    ]);
  });

  it('aceita o curinga do sufixo do login SSO, como a documentação recomenda', () => {
    const comCuringa = PAGADOR.replace(/_[0-9a-f]+$/, '_*');
    const confianca = getDeclaracoes(
      getPropriedades(getTemplate(comCuringa), 'AWS::IAM::Role').AssumeRolePolicyDocument,
    );
    expect(confianca[0]?.Condition).toEqual({ ArnLike: { 'aws:PrincipalArn': comCuringa } });
  });

  it('não confia em ninguém sem o contexto', () => {
    const confianca = getDeclaracoes(
      getPropriedades(getTemplate(), 'AWS::IAM::Role').AssumeRolePolicyDocument,
    );
    expect(confianca).toEqual([
      {
        Sid: 'SemPagadorHumano',
        Effect: 'Deny',
        Principal: { AWS: '*' },
        Action: 'sts:AssumeRole',
      },
    ]);
  });

  it.each([
    [
      'um ARN de sessão do STS',
      `arn:aws:sts::${CONTA}:assumed-role/AWSReservedSSO_Admin_abc/pessoa`,
    ],
    ['uma role fora do SSO', `arn:aws:iam::${CONTA}:role/Admin`],
    ['um curinga amplo', `arn:aws:iam::${CONTA}:role/*`],
    ['curinga em qualquer permissão', `${PREFIXO_SSO}AWSReservedSSO_*`],
    ['curinga de uma letra', `${PREFIXO_SSO}AWSReservedSSO_A*`],
    ['curinga no meio do nome', `${PREFIXO_SSO}AWSReservedSSO_Admin*`],
    ['curinga de ponto', `${PREFIXO_SSO}AWSReservedSSO_.*`],
    ['sufixo curto', `${PREFIXO_SSO}AWSReservedSSO_Admin_abc`],
    ['outra partição', PAGADOR.replace('arn:aws:', 'arn:aws-us-gov:')],
    ['caminho fora do SSO', PAGADOR.replace('sso.amazonaws.com', 'outro.amazonaws.com')],
    ['quebra de linha no fim', `${PAGADOR}\n`],
    ['espaço no fim', `${PAGADOR} `],
    ['um usuário IAM', `arn:aws:iam::${CONTA}:user/pessoa`],
    ['texto qualquer', 'eu'],
  ])('recusa %s como pagador', (_rotulo, pagador) => {
    expect(() => buildStack({ pagadorLocal: pagador })).toThrow(/ARN da role do seu login SSO/);
  });

  it('recusa pagador de outra conta', () => {
    const outraConta = PAGADOR.replace(CONTA, '210987654321');
    expect(() => buildStack({ pagadorLocal: outraConta })).toThrow(/outra conta AWS/);
  });

  it('aceita pagador com região no caminho e stack sem conta definida', () => {
    const comRegiao = PAGADOR.replace('sso.amazonaws.com/', 'sso.amazonaws.com/sa-east-1/');
    expect(() => buildStack({ pagadorLocal: comRegiao })).not.toThrow();
    expect(() =>
      buildStack({ envAgnostic: true, pagadorLocal: PAGADOR.replace(CONTA, '210987654321') }),
    ).not.toThrow();
  });
});
