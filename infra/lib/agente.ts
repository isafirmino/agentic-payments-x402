import { ArnFormat, CfnOutput, RemovalPolicy, Stack, Token, Validations } from 'aws-cdk-lib';
import * as agentcore from 'aws-cdk-lib/aws-bedrockagentcore';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export const NOME_DO_REPOSITORIO = 'agentic-payments-agente';
export const NOME_DO_RUNTIME = 'agentic_payments_agente';
export const MODELO_DE_BASE = 'anthropic.claude-haiku-4-5-20251001-v1:0';
export const PERFIL_DE_INFERENCIA = `us.${MODELO_DE_BASE}`;
export const REGIOES_DO_MODELO = ['us-east-1', 'us-east-2', 'us-west-2'];

const ACOES_DO_MODELO = ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'];
const IMAGENS_GUARDADAS = 10;

function formatParaNag(stack: Stack, recurso: string): string {
  const trocas: [string, string][] = [
    [stack.partition, '<AWS::Partition>'],
    [stack.region, '<AWS::Region>'],
    [stack.account, '<AWS::AccountId>'],
  ];
  return trocas.reduce(
    (texto, [valor, nome]) => (Token.isUnresolved(valor) ? texto.replaceAll(valor, nome) : texto),
    recurso,
  );
}

export class RepositorioDoAgente extends Construct {
  readonly repositorio: ecr.Repository;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.repositorio = new ecr.Repository(this, 'Repositorio', {
      repositoryName: NOME_DO_REPOSITORIO,
      imageTagMutability: ecr.TagMutability.IMMUTABLE,
      imageScanOnPush: true,
      lifecycleRules: [{ maxImageCount: IMAGENS_GUARDADAS }],
      removalPolicy: RemovalPolicy.DESTROY,
      emptyOnDelete: true,
    });
    new CfnOutput(this, 'Uri', {
      description: 'Endereço do repositório da imagem do agente',
      value: this.repositorio.repositoryUri,
    });
  }
}

export interface AgenteProps {
  readonly repositorio: ecr.IRepository;
  readonly tag: string;
  readonly sellerUrl: string;
  readonly buyer: lambda.FunctionUrl;
}

export class Agente extends Construct {
  readonly runtime: agentcore.CfnRuntime;

  constructor(scope: Construct, id: string, props: AgenteProps) {
    super(scope, id);
    const stack = Stack.of(this);
    const role = this.createRole(stack);
    props.repositorio.grantPull(role);
    props.buyer.grantInvokeUrl(role);

    this.runtime = new agentcore.CfnRuntime(this, 'Runtime', {
      agentRuntimeName: NOME_DO_RUNTIME,
      description: 'Agente que monta o roteiro e decide o que comprar.',
      agentRuntimeArtifact: {
        containerConfiguration: {
          containerUri: props.repositorio.repositoryUriForTag(props.tag),
        },
      },
      networkConfiguration: { networkMode: 'PUBLIC' },
      protocolConfiguration: 'HTTP',
      roleArn: role.roleArn,
      environmentVariables: {
        MODEL_ID: PERFIL_DE_INFERENCIA,
        SELLER_URL: props.sellerUrl,
        BUYER_URL: props.buyer.url,
      },
    });
    this.runtime.node.addDependency(role);
  }

  private createRole(stack: Stack): iam.Role {
    const role = new iam.Role(this, 'Role', {
      description: 'Agente: invoca o modelo e o buyer, sem KMS nem DynamoDB.',
      assumedBy: new iam.ServicePrincipal('bedrock-agentcore.amazonaws.com').withConditions({
        StringEquals: { 'aws:SourceAccount': stack.account },
        ArnLike: {
          'aws:SourceArn': stack.formatArn({ service: 'bedrock-agentcore', resource: '*' }),
        },
      }),
    });
    const perfil = stack.formatArn({
      service: 'bedrock',
      resource: 'inference-profile',
      resourceName: PERFIL_DE_INFERENCIA,
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'InvocarPeloPerfilDeInferencia',
        actions: ACOES_DO_MODELO,
        resources: [perfil],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'InvocarOsModelosDeBase',
        actions: ACOES_DO_MODELO,
        resources: REGIOES_DO_MODELO.map((region) =>
          stack.formatArn({
            service: 'bedrock',
            region,
            account: '',
            resource: 'foundation-model',
            resourceName: MODELO_DE_BASE,
          }),
        ),
        conditions: { StringEquals: { 'bedrock:InferenceProfileArn': perfil } },
      }),
    );
    const formatLogs = (resourceName: string): string =>
      stack.formatArn({
        service: 'logs',
        resource: 'log-group',
        resourceName,
        arnFormat: ArnFormat.COLON_RESOURCE_NAME,
      });
    const grupos = formatLogs(`/aws/bedrock-agentcore/runtimes/${NOME_DO_RUNTIME}-*`);
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'PrepararOsLogs',
        actions: ['logs:CreateLogGroup', 'logs:DescribeLogStreams'],
        resources: [grupos],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ListarGruposDeLogs',
        actions: ['logs:DescribeLogGroups'],
        resources: [formatLogs('*')],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EscreverOsLogs',
        actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        resources: [`${grupos}:log-stream:*`],
      }),
    );
    const motivos: [string, string][] = [
      ['*', 'O ecr:GetAuthorizationToken não aceita restrição por recurso.'],
      [
        formatLogs('*'),
        'O AgentCore lista os grupos de log para achar o do runtime; só leitura de nomes.',
      ],
      [grupos, 'O nome do grupo de log termina com um sufixo que o AgentCore cria no deploy.'],
      [
        `${grupos}:log-stream:*`,
        'O AgentCore cria um fluxo de log por sessão, dentro do grupo do runtime.',
      ],
    ];
    for (const [recurso, reason] of motivos) {
      Validations.of(role).acknowledge({
        id: `AwsSolutions-IAM5[Resource::${formatParaNag(stack, recurso)}]`,
        reason,
      });
    }
    return role;
  }
}
