#!/usr/bin/env node
import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AgenticPaymentsStack, REGIAO } from '../lib/agentic-payments-stack.js';

const app = new App();

function readContexto(nome: string, descricao: string): string | undefined {
  const valor: unknown = app.node.tryGetContext(nome);
  if (valor !== undefined && typeof valor !== 'string') {
    throw new Error(`${nome} deve ser um texto com ${descricao}.`);
  }
  return valor;
}

const pagadorLocal = readContexto('pagadorLocal', 'o ARN da role do seu login SSO');
const dominioDeAcesso = readContexto('dominioDeAcesso', 'o prefixo do domínio de login');
const sellerPayTo = readContexto('sellerPayTo', 'o endereço da carteira do seller');
const tagAgente = readContexto('tagAgente', 'a tag da imagem do agente no ECR');

new AgenticPaymentsStack(app, 'AgenticPayments', {
  env: {
    ...(process.env.CDK_DEFAULT_ACCOUNT && { account: process.env.CDK_DEFAULT_ACCOUNT }),
    region: REGIAO,
  },
  ...(pagadorLocal !== undefined && { pagadorLocal }),
  ...(dominioDeAcesso !== undefined && { dominioDeAcesso }),
  ...(sellerPayTo !== undefined && { sellerPayTo }),
  ...(tagAgente !== undefined && { tagAgente }),
});

Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));
