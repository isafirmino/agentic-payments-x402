import { Stack, Tags } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import { Carteira } from './carteira.js';
import { Orcamento } from './orcamento.js';

export const REGIAO = 'us-east-1';

export interface AgenticPaymentsStackProps extends StackProps {
  readonly pagadorLocal?: string;
}

export class AgenticPaymentsStack extends Stack {
  readonly carteira: Carteira;
  readonly orcamento: Orcamento;

  constructor(scope: Construct, id: string, props: AgenticPaymentsStackProps = {}) {
    super(scope, id, props);
    Tags.of(this).add('projeto', 'agentic-payments-x402');
    this.carteira = new Carteira(this, 'Carteira', {
      ...(props.pagadorLocal !== undefined && { pagadorLocal: props.pagadorLocal }),
    });
    this.orcamento = new Orcamento(this, 'Orcamento', {
      rolePagamento: this.carteira.rolePagamento,
    });
  }
}
