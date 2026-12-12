import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AgenticPaymentsStack } from '../lib/agentic-payments-stack.js';

export function buildStack({ envAgnostic = false } = {}): {
  app: App;
  stack: AgenticPaymentsStack;
} {
  const app = new App();
  const stack = new AgenticPaymentsStack(app, 'TestStack', {
    ...(!envAgnostic && { env: { account: '123456789012', region: 'us-east-1' } }),
  });
  return { app, stack };
}

export function withNag(app: App): App {
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
  return app;
}
