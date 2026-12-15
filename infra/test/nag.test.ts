import * as iam from 'aws-cdk-lib/aws-iam';
import { describe, expect, it } from 'vitest';
import { PAGADOR, PAY_TO, TAG, buildStack, withNag } from './helpers.js';

describe('cdk-nag AwsSolutions', () => {
  it.each([
    ['a concrete account/region', {}],
    ['an environment-agnostic stack', { envAgnostic: true }],
    ['a local payer', { pagadorLocal: PAGADOR }],
    ['the seller and the buyer', { sellerPayTo: PAY_TO }],
    ['the whole application', { sellerPayTo: PAY_TO, tagAgente: TAG }],
    [
      'the whole application, environment-agnostic, with a local payer',
      { envAgnostic: true, sellerPayTo: PAY_TO, tagAgente: TAG, pagadorLocal: PAGADOR },
    ],
  ])('synthesizes with no unacknowledged findings for %s', (_label, opcoes) => {
    const { app } = buildStack(opcoes);
    expect(() => withNag(app).synth()).not.toThrow();
  });

  it('blocks a wildcard permission that has no acknowledgment', () => {
    const { app, stack } = buildStack();
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    role.addToPolicy(new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));
    expect(() => withNag(app).synth()).toThrow(/AwsSolutions-IAM5/);
  });
});
