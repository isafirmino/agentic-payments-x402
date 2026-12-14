import { CfnOutput, RemovalPolicy, Validations } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export const NOME_DA_TABELA = 'AgenticPayments-Orcamento';
export const ATRIBUTO_DE_EXPIRACAO = 'expiraEm';
export const ACOES_DO_PAGAMENTO = ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'];

export interface OrcamentoProps {
  readonly rolePagamento: iam.IRole;
}

export class Orcamento extends Construct {
  readonly tabela: dynamodb.Table;

  constructor(scope: Construct, id: string, props: OrcamentoProps) {
    super(scope, id);

    this.tabela = new dynamodb.Table(this, 'Tabela', {
      tableName: NOME_DA_TABELA,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: ATRIBUTO_DE_EXPIRACAO,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false },
      removalPolicy: RemovalPolicy.DESTROY,
    });

    props.rolePagamento.addToPrincipalPolicy(
      new iam.PolicyStatement({
        sid: 'ReservarNoOrcamento',
        actions: ACOES_DO_PAGAMENTO,
        resources: [this.tabela.tableArn],
      }),
    );

    Validations.of(this.tabela).acknowledge({
      id: 'AwsSolutions-DDB3',
      reason:
        'Dados de teste com TTL de 90 dias; a evidência fica no repositório, e o point-in-time recovery custaria sem benefício (ADR 0011).',
    });

    new CfnOutput(this, 'TabelaOrcamento', {
      description: 'Tabela de tarefas, reservas e gastos do buyer',
      value: this.tabela.tableName,
    });
  }
}
