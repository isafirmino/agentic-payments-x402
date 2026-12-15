# 09 — Infraestrutura e deploy manual

Issue: #56

## Problema

Até aqui, apenas a carteira (KMS + role de pagamento), a tabela de orçamento (DynamoDB) e o acesso (Cognito) sobem na AWS. O seller, o buyer, o agente e a API ainda rodam na máquina local da operadora, exigindo cinco terminais abertos e uma credencial humana para assinar no KMS. Para cumprir o desafio, toda a camada de backend e o agente precisam rodar na AWS por deploy manual em CDK, com menor privilégio e funcionando com os serviços locais desligados.

## Solução

A stack CDK `AgenticPayments` (em `us-east-1`) passa a publicar toda a aplicação na AWS por deploy manual pelo terminal:

- **Seller:** Lambda Node 24 com Function URL pública (`AuthType.NONE`, sem Cognito), expondo as três rotas pagas via x402 e o catálogo gratuito, usando o `SELLER_PAY_TO` informado no deploy por contexto.
- **Buyer:** Lambda Node 24 executada sob a role `AgenticPayments-Pagamento` (única com `kms:Sign`) e exposta por Function URL autenticada por IAM (`AuthType.AWS_IAM`), sem VPC/NAT Gateway. No deploy final (sem `-c pagadorLocal`), apenas a Lambda do buyer assume a role de pagamento.
- **Agente:** repositório ECR (`agentic-payments-agente`) e `CfnRuntime` do **Bedrock AgentCore** rodando a imagem `linux/arm64` de `agent/Dockerfile` enviada manualmente pela operadora. A role do agente tem permissão somente para invocar o modelo no Bedrock, ler a imagem no ECR, gravar logs e invocar a Function URL do buyer (assinando com SigV4) — nunca KMS nem DynamoDB.
- **API autenticada:** Lambda Node 24 com Function URL pública (`AuthType.NONE`, timeout de 300 s, protegida pela validação de access token do Cognito já implementada na `api/`), CORS configurado para `http://localhost:5173`, role própria com acesso apenas à tabela de tarefas e permissão `bedrock-agentcore:InvokeAgentRuntime` no runtime do agente (nunca KMS).
- **Frontend:** permanece local (`http://localhost:5173`) apontando para a URL `https://` da API na AWS e para o Cognito na AWS (a conta de estudo não libera CloudFront). Com todos os serviços locais desligados, a aplicação inteira responde pela AWS (via API/CLI e via frontend apontado para a AWS).

## Histórias

1. Como operadora, eu quero subir toda a aplicação na AWS por deploy manual com CDK no terminal (nunca por CI/CD), sem substituir nem perder a chave KMS existente.
2. Como operadora, eu quero passar `SELLER_PAY_TO` e a tag da imagem do agente por contexto do CDK, sem versionar endereços reais nem depender de build Docker ARM64 dentro do CI.
3. Como pessoa convidada, eu quero autenticar no Cognito e conversar com o agente pela API na AWS com os serviços locais (seller, buyer, agent, api) desligados.
4. Como pessoa sem token, ao chamar a API na AWS, eu continuo recebendo `401` sem criar tarefa, invocar o agente ou iniciar compra.
5. Como cliente x402 qualquer, eu continuo consultando `/catalogo` e pagando as rotas do seller na AWS sem login no Cognito.
6. Como operadora, eu quero garantir por IAM que apenas o agente invoque o buyer, que o agente nunca acesse KMS nem DynamoDB e que, no deploy final, apenas a Lambda do buyer assine no KMS.
7. Como operadora, eu quero instruções claras no README para configurar a partir de um clone limpo, executar o deploy manual, testar sem serviços locais e remover todos os recursos ao fim do desafio.

## Critérios de aceite

- [ ] A stack CDK `AgenticPayments` define seller (Lambda + Function URL pública), buyer (Lambda na role `AgenticPayments-Pagamento` + Function URL `AWS_IAM`), agente (ECR + Bedrock AgentCore `CfnRuntime`) e API (Lambda + Function URL com timeout 300 s e CORS para o frontend local), mantendo KMS, DynamoDB e Cognito sem substituição destrutiva.
- [ ] `buyer/` tem handler Lambda (`buyer/src/lambda.ts`) empacotado em bundle CJS com testes; `agent/` assina chamadas `https://` ao buyer com SigV4 (`lambda`); `api/` invoca o AgentCore Runtime via SDK AWS (`AGENTE_RUNTIME_ARN`) e exige configuração explícita quando em Lambda.
- [ ] `infra/` passa no `cdk synth` com `cdk-nag` (`AwsSolutionsChecks`) sem pendências não justificadas, com todas as supressões documentadas no código e em `infra/README.md`, e testadas em `infra/test/nag.test.ts` (stack base e stack completa).
- [ ] O CI roda apenas lint, testes, build de bundles e `cdk synth` — nunca deploy.
- [ ] O `README.md` e `infra/README.md` trazem diagrama de arquitetura, passos a partir de um clone limpo, deploy manual em duas etapas (base/ECR → imagem ARM64 → AgentCore/API), uso com serviços locais desligados e remoção completa dos recursos (incluindo exclusão agendada da chave KMS e nota sobre `CDKToolkit`).
- [ ] Roteiro de evidência com serviços locais desligados criado em `docs/evidencias/unidade-9.md`.

## Decisões de implementação

- **Exposição por Lambda Function URLs ([ADR 0020](../../docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)):** evita o limite de 29–30 s do API Gateway em turnos com Bedrock + x402, evita custo de VPC/NAT Gateway e permite autenticação `AWS_IAM` direta entre o AgentCore Runtime e o buyer.
- **Frontend local:** sem hospedagem no CloudFront (indisponível na conta); `frontend/` roda localmente em `http://localhost:5173` apontando para a URL HTTPS da API na AWS, e `ORIGEM_DO_FRONTEND` na Lambda da API libera `http://localhost:5173`.
- **Imagem do agente via ECR + contexto `-c tagAgente`:** a stack cria o repositório ECR (`agentic-payments-agente`, com remoção limpa no destroy); o `CfnRuntime` e a Lambda da API são criados quando `-c sellerPayTo` e `-c tagAgente` são informados (com validação de formato), mantendo o `cdk synth` rápido e sem Docker no CI.
- **Bundles CJS com `esbuild`:** `seller/`, `buyer/` e `api/` expõem `npm run build:lambda` gerando `dist-lambda/index.cjs` (com `buyer/` instalado antes de `api/`), verificado por teste de carga do bundle e empacotado via `lambda.Code.fromAsset` no CDK.
- **Logs explícitos sem `AWSLambdaBasicExecutionRole`:** cada Lambda tem seu próprio `logs.LogGroup` (retenção 7 dias, `RemovalPolicy.DESTROY`) e permissão mínima `logs:CreateLogStream`/`logs:PutLogEvents` apenas nesse ARN, eliminando permissões gerenciadas amplas (`AwsSolutions-IAM4`).
- **Role `AgenticPayments-Pagamento`:** assume-se por `lambda.amazonaws.com` (restrita por `aws:SourceArn` da função do buyer) e, opcionalmente, por `-c pagadorLocal=<ARN>` durante a transição; no deploy final sem `pagadorLocal`, apenas a Lambda do buyer assina no KMS.

## Decisões de teste

- **Adapters:** testes unitários em `buyer/test/lambda.test.ts` (incluindo bloqueio de cabeçalhos de navegador e carga do bundle), `agent/tests/test_buyer.py` (assinatura SigV4 em `https://` e sem assinatura em `http://127.0.0.1`) e `api/test/agente-aws.test.ts` (invocação AgentCore com `runtimeSessionId`, SSE, `429` e erros).
- **Infraestrutura (`infra/test/`):** testes de template verificando Lambdas, Function URLs (`NONE` no seller/API, `AWS_IAM` no buyer), trust policy e menor privilégio de cada role (agente sem KMS/DynamoDB, API sem KMS, buyer na role de pagamento), ECR, `CfnRuntime` e `cdk-nag` sem achados não justificados na stack base e na stack completa.
- **Manual:** deploy real pela operadora e verificação com serviços locais desligados em `docs/evidencias/unidade-9.md`.

## Fora de escopo

- Publicação do frontend em CloudFront ou domínio customizado.
- Deploy automático via CI/CD.
- Streaming SSE da API para o frontend (mantém resposta completa dentro do timeout de 300 s).
- Evidências finais consolidadas no README (Unidade 10), viabilidade econômica (Unidade 11) e KPI/apresentação (Unidade 12).

## Emenda — 2026-12-15

- **Confiança da role de pagamento:** em vez de `aws:SourceArn` na trust policy, a role confia em `lambda.amazonaws.com`, e um `Deny` de `kms:Sign` na política da própria role vale para toda Lambda que não seja a do buyer, pela chave `lambda:SourceFunctionArn`. A documentação do Lambda não prevê `aws:SourceArn` na trust policy da role de execução; a condição nova é a que ela documenta para esse caso. Com `-c pagadorLocal`, o login SSO informado também assina.
- **Etapas:** sem contexto, a stack tem a base e o ECR. Com `-c sellerPayTo`, ganha o seller e o buyer. Com `-c sellerPayTo` e `-c tagAgente`, ganha o agente e a API. Um deploy sem um contexto já usado **remove** o que ele criou.
- **CORS:** fica só no código da API, por `ORIGEM_DO_FRONTEND`, e não na Function URL, para o cabeçalho não sair duplicado.

## Emenda — 2026-12-15

A resposta da mensagem passa a ser transmitida, com as etapas do agente, a quem pede `Accept: text/event-stream` ([ADR 0021](../../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)). Reverte o item "Streaming SSE da API para o frontend" de Fora de escopo: a Function URL da API usa `RESPONSE_STREAM`. O agente e a API precisam ser publicados juntos.

## Emenda — 2026-12-15 (login no cartão)

O aplicativo do Cognito passa a aceitar `ALLOW_USER_PASSWORD_AUTH`, e os endereços de retorno e saída do frontend são removidos; o da CLI fica ([ADR 0023](../../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md)). A reserva simulada não exige permissão nova.
