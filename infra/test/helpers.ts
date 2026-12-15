import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AgenticPaymentsStack, REGIAO } from '../lib/agentic-payments-stack.js';

export const CONTA = '123456789012';
export const RAIZ_DA_CONTA = {
  AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:iam::${CONTA}:root`]] },
};
export const PAGADOR = `arn:aws:iam::${CONTA}:role/aws-reserved/sso.amazonaws.com/AWSReservedSSO_AdministratorAccess_0123456789abcdef`;

export const PAY_TO = '0x000000000000000000000000000000000000dEaD';
export const TAG = 'teste';

export function createPacotesFalsos(pacotes = ['seller', 'buyer', 'api']): string {
  const raiz = mkdtempSync(join(tmpdir(), 'infra-'));
  for (const pacote of pacotes) {
    const pasta = join(raiz, pacote, 'dist-lambda');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, 'index.cjs'), 'exports.handler = async () => ({ statusCode: 200 });');
  }
  return raiz;
}

const PACOTES = createPacotesFalsos();

export function buildStack({
  envAgnostic = false,
  pagadorLocal,
  dominioDeAcesso,
  sellerPayTo,
  tagAgente,
  raizDosPacotes = PACOTES,
}: {
  envAgnostic?: boolean;
  pagadorLocal?: string;
  dominioDeAcesso?: string;
  sellerPayTo?: string;
  tagAgente?: string;
  raizDosPacotes?: string;
} = {}): {
  app: App;
  stack: AgenticPaymentsStack;
} {
  const app = new App();
  const stack = new AgenticPaymentsStack(app, 'TestStack', {
    ...(!envAgnostic && { env: { account: CONTA, region: REGIAO } }),
    ...(pagadorLocal !== undefined && { pagadorLocal }),
    ...(dominioDeAcesso !== undefined && { dominioDeAcesso }),
    ...(sellerPayTo !== undefined && { sellerPayTo }),
    ...(tagAgente !== undefined && { tagAgente }),
    raizDosPacotes,
  });
  return { app, stack };
}

export function withNag(app: App): App {
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
  return app;
}
