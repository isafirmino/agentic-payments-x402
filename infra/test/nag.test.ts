import * as iam from 'aws-cdk-lib/aws-iam';
import { describe, expect, it } from 'vitest';
import { buildStack, withNag } from './helpers.js';

describe('cdk-nag AwsSolutions', () => {
  it.each([
    ['a concrete account/region', false],
    ['an environment-agnostic stack', true],
  ])('synthesizes with no unacknowledged findings for %s', (_label, envAgnostic) => {
    const { app } = buildStack({ envAgnostic });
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
