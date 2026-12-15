import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RemovalPolicy, Validations } from 'aws-cdk-lib';
import type { Duration } from 'aws-cdk-lib';
import type * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';

export type Pacote = 'seller' | 'buyer' | 'api';

export const RAIZ_DO_REPOSITORIO = fileURLToPath(new URL('../../', import.meta.url));

export interface FuncaoProps {
  readonly pacote: Pacote;
  readonly nome: string;
  readonly descricao: string;
  readonly role: iam.Role;
  readonly prazo: Duration;
  readonly memoriaMb: number;
  readonly ambiente: Record<string, string>;
  readonly raizDosPacotes?: string;
}

function getPastaDoBundle(pacote: Pacote, raiz: string): string {
  const pasta = join(raiz, pacote, 'dist-lambda');
  if (!existsSync(join(pasta, 'index.cjs'))) {
    throw new Error(
      `Falta o bundle de ${pacote}/: rode npm ci e npm run build:lambda em ${pacote}/ antes do synth.`,
    );
  }
  return pasta;
}

export function createFuncao(scope: Construct, props: FuncaoProps): lambda.Function {
  const registros = new logs.LogGroup(scope, 'Registros', {
    logGroupName: `/aws/lambda/${props.nome}`,
    retention: logs.RetentionDays.ONE_WEEK,
    removalPolicy: RemovalPolicy.DESTROY,
  });
  registros.grantWrite(props.role);
  const funcao = new lambda.Function(scope, 'Funcao', {
    functionName: props.nome,
    description: props.descricao,
    runtime: lambda.Runtime.NODEJS_24_X,
    architecture: lambda.Architecture.ARM_64,
    handler: 'index.handler',
    code: lambda.Code.fromAsset(
      getPastaDoBundle(props.pacote, props.raizDosPacotes ?? RAIZ_DO_REPOSITORIO),
    ),
    role: props.role,
    timeout: props.prazo,
    memorySize: props.memoriaMb,
    environment: props.ambiente,
    logGroup: registros,
  });
  Validations.of(funcao).acknowledge({
    id: 'AwsSolutions-L1',
    reason:
      'Node 24 LTS é a versão do projeto inteiro (.nvmrc e CI); as Lambdas sobem de versão junto com ela.',
  });
  return funcao;
}
