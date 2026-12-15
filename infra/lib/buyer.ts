import { ArnFormat, CfnOutput, Duration, Stack } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import type { Carteira } from './carteira.js';
import { createFuncao } from './funcao.js';

export const NOME_DO_BUYER = 'AgenticPayments-Buyer';

export interface BuyerProps {
  readonly carteira: Carteira;
  readonly payTo: string;
  readonly sellerUrl: string;
  readonly raizDosPacotes?: string;
}

export class Buyer extends Construct {
  readonly endereco: lambda.FunctionUrl;

  constructor(scope: Construct, id: string, props: BuyerProps) {
    super(scope, id);
    const { carteira } = props;
    carteira.rolePagamento.addToPrincipalPolicy(
      new iam.PolicyStatement({
        sid: 'NegarAssinaturaDeOutraLambda',
        effect: iam.Effect.DENY,
        actions: ['kms:Sign'],
        resources: [carteira.chave.keyArn],
        conditions: {
          ArnNotEquals: {
            'lambda:SourceFunctionArn': Stack.of(this).formatArn({
              service: 'lambda',
              resource: 'function',
              resourceName: NOME_DO_BUYER,
              arnFormat: ArnFormat.COLON_RESOURCE_NAME,
            }),
          },
          ...(carteira.temPagadorLocal && { Null: { 'lambda:SourceFunctionArn': 'false' } }),
        },
      }),
    );
    const funcao = createFuncao(this, {
      pacote: 'buyer',
      nome: NOME_DO_BUYER,
      descricao: 'Aplica o teto, valida a oferta e assina o pagamento no KMS.',
      role: carteira.rolePagamento,
      prazo: Duration.seconds(120),
      memoriaMb: 1024,
      ambiente: { SELLER_PAY_TO: props.payTo, SELLER_URL: props.sellerUrl },
      ...(props.raizDosPacotes !== undefined && { raizDosPacotes: props.raizDosPacotes }),
    });
    this.endereco = funcao.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });

    new CfnOutput(this, 'Url', {
      description: 'URL do buyer, só para chamadas assinadas por IAM (BUYER_URL)',
      value: this.endereco.url,
    });
  }
}
