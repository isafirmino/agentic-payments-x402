import { Stack, Tags } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import { isAddress, zeroAddress } from 'viem';
import { Acesso } from './acesso.js';
import { Agente, RepositorioDoAgente } from './agente.js';
import { Api } from './api.js';
import { Buyer } from './buyer.js';
import { Carteira } from './carteira.js';
import { Orcamento } from './orcamento.js';
import { Seller } from './seller.js';

export const REGIAO = 'us-east-1';

export interface AgenticPaymentsStackProps extends StackProps {
  readonly pagadorLocal?: string;
  readonly dominioDeAcesso?: string;
  readonly sellerPayTo?: string;
  readonly tagAgente?: string;
  readonly raizDosPacotes?: string;
}

const FORMATO_DA_TAG = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function validateAplicacao({ sellerPayTo, tagAgente }: AgenticPaymentsStackProps): void {
  if (sellerPayTo !== undefined && (!isAddress(sellerPayTo) || sellerPayTo === zeroAddress)) {
    throw new Error(
      'sellerPayTo deve ser um endereço EVM não nulo, com o checksum correto ou todo em minúsculas.',
    );
  }
  if (tagAgente !== undefined && !FORMATO_DA_TAG.test(tagAgente)) {
    throw new Error('tagAgente deve ser uma tag de imagem válida, com até 128 caracteres.');
  }
  if (tagAgente !== undefined && sellerPayTo === undefined) {
    throw new Error('tagAgente precisa de sellerPayTo: o agente depende do seller e do buyer.');
  }
}

export class AgenticPaymentsStack extends Stack {
  readonly carteira: Carteira;
  readonly orcamento: Orcamento;
  readonly acesso: Acesso;

  constructor(scope: Construct, id: string, props: AgenticPaymentsStackProps = {}) {
    super(scope, id, props);
    validateAplicacao(props);
    Tags.of(this).add('projeto', 'agentic-payments-x402');
    this.carteira = new Carteira(this, 'Carteira', {
      ...(props.pagadorLocal !== undefined && { pagadorLocal: props.pagadorLocal }),
      assinaPorLambda: props.sellerPayTo !== undefined,
    });
    this.orcamento = new Orcamento(this, 'Orcamento', {
      rolePagamento: this.carteira.rolePagamento,
    });
    this.acesso = new Acesso(this, 'Acesso', {
      ...(props.dominioDeAcesso !== undefined && { dominio: props.dominioDeAcesso }),
    });
    const { repositorio } = new RepositorioDoAgente(this, 'ImagemDoAgente');
    if (props.sellerPayTo === undefined) {
      return;
    }
    const pacotes = props.raizDosPacotes !== undefined && { raizDosPacotes: props.raizDosPacotes };
    const seller = new Seller(this, 'Seller', { payTo: props.sellerPayTo, ...pacotes });
    const buyer = new Buyer(this, 'Buyer', {
      carteira: this.carteira,
      payTo: props.sellerPayTo,
      sellerUrl: seller.endereco.url,
      ...pacotes,
    });
    if (props.tagAgente === undefined) {
      return;
    }
    const agente = new Agente(this, 'Agente', {
      repositorio,
      tag: props.tagAgente,
      sellerUrl: seller.endereco.url,
      buyer: buyer.endereco,
    });
    new Api(this, 'Api', {
      acesso: this.acesso,
      tabela: this.orcamento.tabela,
      runtimeArn: agente.runtime.attrAgentRuntimeArn,
      ...pacotes,
    });
  }
}
