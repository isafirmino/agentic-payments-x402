# Plano técnico — Infraestrutura e deploy manual

Guia de implementação; o contrato é o [`spec.md`](spec.md).

| Ordem | Task                                             | O que muda                                                                                                                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Pré-requisito de `#57`: adaptadores AWS          | `buyer/src/lambda.ts` + `build:lambda` (`esbuild` CJS) em `seller/`, `buyer/` e `api/`; assinatura SigV4 (`botocore`) em `agent/agente/buyer.py` para `https://`; invocador Bedrock AgentCore (`@aws-sdk/client-bedrock-agentcore`) em `api/src/agente.ts` + `AGENTE_RUNTIME_ARN` em `api/src/config.ts`. Testes nos três pacotes.                      |
| 2     | #57 Stack CDK da aplicação                       | `infra/lib/seller.ts`, `infra/lib/buyer.ts`, `infra/lib/agente.ts`, `infra/lib/api.ts`, atualização de `infra/lib/carteira.ts`, `infra/lib/agentic-payments-stack.ts` e `infra/bin/app.ts`. Testes de template em `infra/test/aplicacao.test.ts` e atualização de `.github/workflows/pr.yml` para gerar os bundles antes de `cdk synth` no job `infra`. |
| 3     | #58 Justificar as supressões do cdk-nag          | Revisão granular das supressões em toda a stack completa, cobertura em `infra/test/nag.test.ts` (stack base, stack completa com e sem `pagadorLocal`) e tabela de supressões em `infra/README.md`.                                                                                                                                                      |
| 4     | #59, #60 e #61 Documentação, evidência e remoção | `README.md` (Arquitetura, clone limpo, deploy manual, uso sem serviços locais, remoção), `infra/README.md` (passo a passo completo de deploy em 2 etapas e limpeza) e `docs/evidencias/unidade-9.md`.                                                                                                                                                   |

## Reaproveitar

- `seller/src/lambda.ts` e `api/src/lambda.ts` (já existentes com `@hono/aws-lambda`).
- `buyer/src/servico.ts` (`createServico`), reutilizado pelo novo `buyer/src/lambda.ts`.
- `agent/Dockerfile` (`linux/arm64`, porta 8080, `/ping` e `/invocations`).
- `infra/lib/carteira.ts`, `infra/lib/orcamento.ts` e `infra/lib/acesso.ts` (mantendo os mesmos logical IDs e nomes físicos para evitar substituição destrutiva).

## Cuidados

- **Não recriar recursos existentes:** manter `Carteira`, `Orcamento` e `Acesso` com os mesmos IDs e nomes (`AgenticPayments-Pagamento`, `AgenticPayments-Orcamento`, alias `alias/agentic-payments-buyer`).
- **SigV4 em Lambda Function URL `AWS_IAM`:** exige o cabeçalho `x-amz-content-sha256` (hash SHA-256 do corpo em hex) em todas as requisições `GET` e `POST`.
- **Bundle CJS do `api/`:** `buyer/` precisa estar instalado antes de empacotar `api/`; testar que `index.cjs` carrega e responde `401` sem erro de módulo.
- **Role do AgentCore Runtime:** confiar em `bedrock-agentcore.amazonaws.com` com condições `aws:SourceAccount` e `aws:SourceArn` (prevenção de confused deputy); conceder `ecr:GetAuthorizationToken`, pull somente no repositório `agentic-payments-agente`, `bedrock:InvokeModel`/`InvokeModelWithResponseStream`, logs do AgentCore e `lambda:InvokeFunctionUrl` somente na Lambda do buyer.
- **Nenhuma credencial ou endereço real no Git:** `sellerPayTo` e `pagadorLocal` sempre por contexto `-c` no terminal.
