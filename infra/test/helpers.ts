import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AgenticPaymentsStack, REGIAO } from '../lib/agentic-payments-stack.js';

export const CONTA = '123456789012';
export const RAIZ_DA_CONTA = {
  AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:iam::${CONTA}:root`]] },
};
export const PAGADOR = `arn:aws:iam::${CONTA}:role/aws-reserved/sso.amazonaws.com/AWSReservedSSO_AdministratorAccess_0123456789abcdef`;

export function buildStack({
  envAgnostic = false,
  pagadorLocal,
  dominioDeAcesso,
}: { envAgnostic?: boolean; pagadorLocal?: string; dominioDeAcesso?: string } = {}): {
  app: App;
  stack: AgenticPaymentsStack;
} {
  const app = new App();
  const stack = new AgenticPaymentsStack(app, 'TestStack', {
    ...(!envAgnostic && { env: { account: CONTA, region: REGIAO } }),
    ...(pagadorLocal !== undefined && { pagadorLocal }),
    ...(dominioDeAcesso !== undefined && { dominioDeAcesso }),
  });
  return { app, stack };
}

export function withNag(app: App): App {
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
  return app;
}
