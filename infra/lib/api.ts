import { CfnOutput, Duration } from 'aws-cdk-lib';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import type { Acesso } from './acesso.js';
import { RETORNO_DO_FRONTEND } from './acesso.js';
import { createFuncao } from './funcao.js';

export const NOME_DA_API = 'AgenticPayments-Api';
export const ACOES_DA_API_NA_TABELA = ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'];

export interface ApiProps {
  readonly acesso: Acesso;
  readonly tabela: dynamodb.Table;
  readonly runtimeArn: string;
  readonly raizDosPacotes?: string;
}

export class Api extends Construct {
  constructor(scope: Construct, id: string, props: ApiProps) {
    super(scope, id);
    const role = new iam.Role(this, 'Role', {
      description: 'API: cria e lê tarefas e chama o agente, sem KMS.',
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'CriarELerTarefas',
        actions: ACOES_DA_API_NA_TABELA,
        resources: [props.tabela.tableArn],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ChamarOAgente',
        actions: ['bedrock-agentcore:InvokeAgentRuntime'],
        resources: [props.runtimeArn, `${props.runtimeArn}/runtime-endpoint/DEFAULT`],
      }),
    );
    const funcao = createFuncao(this, {
      pacote: 'api',
      nome: NOME_DA_API,
      descricao: 'Confere o login do Cognito, cria tarefas e conversa com o agente.',
      role,
      prazo: Duration.seconds(300),
      memoriaMb: 512,
      ambiente: {
        COGNITO_USER_POOL_ID: props.acesso.usuarios.userPoolId,
        COGNITO_CLIENT_ID: props.acesso.aplicativo.userPoolClientId,
        AGENTE_RUNTIME_ARN: props.runtimeArn,
        ORIGEM_DO_FRONTEND: new URL(RETORNO_DO_FRONTEND).origin,
      },
      ...(props.raizDosPacotes !== undefined && { raizDosPacotes: props.raizDosPacotes }),
    });
    const endereco = funcao.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      invokeMode: lambda.InvokeMode.RESPONSE_STREAM,
    });

    new CfnOutput(this, 'Url', {
      description: 'URL da API, que exige o login do Cognito (API_URL)',
      value: endereco.url,
    });
  }
}
