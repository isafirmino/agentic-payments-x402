import { CfnOutput, Duration, RemovalPolicy, Stack, Token, Validations } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Construct } from 'constructs';

export const NOME_DA_ROLE = 'AgenticPayments-Pagamento';
export const ALIAS_DA_CHAVE = 'alias/agentic-payments-buyer';
export const JANELA_DE_EXCLUSAO_DIAS = 7;

const ACOES_DE_ADMINISTRACAO = [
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
];

const FORMATO_DO_PAGADOR =
  /^arn:aws:iam::(\d{12}):role\/aws-reserved\/sso\.amazonaws\.com\/(?:[a-z]{2}(?:-[a-z]+)+-\d\/)?AWSReservedSSO_[\w+=,.@-]+_(?:[0-9a-f]{16}|\*)$/;

export interface CarteiraProps {
  readonly pagadorLocal?: string;
  readonly assinaPorLambda?: boolean;
}

function validatePagador(stack: Stack, pagador: string): void {
  const encontrado = FORMATO_DO_PAGADOR.exec(pagador);
  if (!encontrado) {
    throw new Error(
      'pagadorLocal deve ser o ARN da role do seu login SSO: arn:aws:iam::<conta>:role/aws-reserved/sso.amazonaws.com/[<região>/]AWSReservedSSO_<permissão>_<sufixo>, com o sufixo de 16 caracteres ou * no lugar dele.',
    );
  }
  if (!Token.isUnresolved(stack.account) && encontrado[1] !== stack.account) {
    throw new Error(
      'pagadorLocal é de outra conta AWS; use o ARN da conta onde a stack é implantada.',
    );
  }
}

function getQuemAssume({ pagadorLocal, assinaPorLambda }: CarteiraProps): iam.IPrincipal {
  const lambda = new iam.ServicePrincipal('lambda.amazonaws.com');
  if (pagadorLocal === undefined) {
    return assinaPorLambda === true ? lambda : new iam.AccountRootPrincipal();
  }
  const pessoa = new iam.AccountRootPrincipal().withConditions({
    ArnLike: { 'aws:PrincipalArn': pagadorLocal },
  });
  return assinaPorLambda === true ? new iam.CompositePrincipal(lambda, pessoa) : pessoa;
}

export class Carteira extends Construct {
  readonly chave: kms.Key;
  readonly rolePagamento: iam.Role;
  readonly temPagadorLocal: boolean;

  constructor(scope: Construct, id: string, props: CarteiraProps = {}) {
    super(scope, id);
    const stack = Stack.of(this);
    this.temPagadorLocal = props.pagadorLocal !== undefined;
    if (props.pagadorLocal !== undefined) {
      validatePagador(stack, props.pagadorLocal);
    }

    this.rolePagamento = new iam.Role(this, 'RolePagamento', {
      roleName: NOME_DA_ROLE,
      description: 'Única role que pode assinar com a chave da carteira do buyer.',
      maxSessionDuration: Duration.hours(1),
      assumedBy: getQuemAssume(props),
    });
    if (props.pagadorLocal === undefined && props.assinaPorLambda !== true) {
      (this.rolePagamento.node.defaultChild as iam.CfnRole).addPropertyOverride(
        'AssumeRolePolicyDocument',
        {
          Version: '2012-10-17',
          Statement: [
            {
              Sid: 'SemPagadorHumano',
              Effect: 'Deny',
              Principal: { AWS: '*' },
              Action: 'sts:AssumeRole',
            },
          ],
        },
      );
    }

    const arnDaRole = this.rolePagamento.roleArn;
    this.chave = new kms.Key(this, 'Chave', {
      description: 'Carteira do buyer (Base Sepolia): a chave privada nunca sai do KMS.',
      keySpec: kms.KeySpec.ECC_SECG_P256K1,
      keyUsage: kms.KeyUsage.SIGN_VERIFY,
      alias: ALIAS_DA_CHAVE,
      pendingWindow: Duration.days(JANELA_DE_EXCLUSAO_DIAS),
      removalPolicy: RemovalPolicy.RETAIN,
      policy: new iam.PolicyDocument({
        statements: [
          // nosemgrep: cdk-iam-wildcard-resource
          new iam.PolicyStatement({
            sid: 'AdministrarSemAssinar',
            principals: [new iam.AccountRootPrincipal()],
            actions: ACOES_DE_ADMINISTRACAO,
            resources: ['*'],
          }),
          // nosemgrep: cdk-iam-wildcard-resource
          new iam.PolicyStatement({
            sid: 'AssinarPelaRolePagamento',
            principals: [new iam.ArnPrincipal(arnDaRole)],
            actions: ['kms:Sign', 'kms:GetPublicKey'],
            resources: ['*'],
          }),
          // nosemgrep: cdk-iam-wildcard-resource
          new iam.PolicyStatement({
            sid: 'NegarAssinaturaForaDaRole',
            effect: iam.Effect.DENY,
            principals: [new iam.AnyPrincipal()],
            actions: ['kms:Sign'],
            resources: ['*'],
            conditions: { ArnNotEquals: { 'aws:PrincipalArn': arnDaRole } },
          }),
        ],
      }),
    });

    Validations.of(this.chave).acknowledge({
      id: 'AwsSolutions-KMS5',
      reason:
        'Chave assimétrica secp256k1 não suporta rotação automática; trocar a chave muda o endereço da carteira (ADR 0008).',
    });

    new CfnOutput(this, 'ChaveId', {
      description: 'Id da chave KMS da carteira do buyer',
      value: this.chave.keyId,
    });
    new CfnOutput(this, 'RolePagamentoArn', {
      description: 'ARN da role que assina os pagamentos',
      value: arnDaRole,
    });
  }
}
