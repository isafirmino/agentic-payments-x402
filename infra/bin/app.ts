#!/usr/bin/env node
import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AgenticPaymentsStack, REGIAO } from '../lib/agentic-payments-stack.js';

const app = new App();
const pagadorLocal: unknown = app.node.tryGetContext('pagadorLocal');
if (pagadorLocal !== undefined && typeof pagadorLocal !== 'string') {
  throw new Error('pagadorLocal deve ser um texto com o ARN da role do seu login SSO.');
}
const dominioDeAcesso: unknown = app.node.tryGetContext('dominioDeAcesso');
if (dominioDeAcesso !== undefined && typeof dominioDeAcesso !== 'string') {
  throw new Error('dominioDeAcesso deve ser um texto com o prefixo do domínio de login.');
}

new AgenticPaymentsStack(app, 'AgenticPayments', {
  env: {
    ...(process.env.CDK_DEFAULT_ACCOUNT && { account: process.env.CDK_DEFAULT_ACCOUNT }),
    region: REGIAO,
  },
  ...(pagadorLocal !== undefined && { pagadorLocal }),
  ...(dominioDeAcesso !== undefined && { dominioDeAcesso }),
});

Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));
