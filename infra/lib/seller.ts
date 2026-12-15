import { CfnOutput, Duration } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import { createFuncao } from './funcao.js';

export const NOME_DO_SELLER = 'AgenticPayments-Seller';

export interface SellerProps {
  readonly payTo: string;
  readonly raizDosPacotes?: string;
}

export class Seller extends Construct {
  readonly endereco: lambda.FunctionUrl;

  constructor(scope: Construct, id: string, props: SellerProps) {
    super(scope, id);
    const role = new iam.Role(this, 'Role', {
      description: 'Seller: só escreve os próprios logs.',
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    const funcao = createFuncao(this, {
      pacote: 'seller',
      nome: NOME_DO_SELLER,
      descricao: 'Vende dados de viagem por x402, sem login.',
      role,
      prazo: Duration.seconds(60),
      memoriaMb: 512,
      ambiente: { SELLER_PAY_TO: props.payTo },
      ...(props.raizDosPacotes !== undefined && { raizDosPacotes: props.raizDosPacotes }),
    });
    this.endereco = funcao.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE });

    new CfnOutput(this, 'Url', {
      description: 'URL pública do seller (SELLER_URL)',
      value: this.endereco.url,
    });
  }
}
