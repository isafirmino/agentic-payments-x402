import * as iam from 'aws-cdk-lib/aws-iam';
import { describe, expect, it } from 'vitest';
import { PAGADOR, buildStack, withNag } from './helpers.js';

describe('cdk-nag AwsSolutions', () => {
  it.each([
    ['a concrete account/region', false, undefined],
    ['an environment-agnostic stack', true, undefined],
    ['a local payer', false, PAGADOR],
  ])('synthesizes with no unacknowledged findings for %s', (_label, envAgnostic, pagadorLocal) => {
    const { app } = buildStack({ envAgnostic, ...(pagadorLocal && { pagadorLocal }) });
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
