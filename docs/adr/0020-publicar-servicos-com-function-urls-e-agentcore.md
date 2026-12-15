# 0020 — Publicar serviços com Lambda Function URLs, ECR e Bedrock AgentCore

Status: aceita

Data: 2026-12-15

## Contexto

A Unidade 9 publica seller, buyer, agente e API na AWS por deploy manual com CDK em `us-east-1` (ADR 0009), mantendo o deploy fora do CI/CD e respeitando o menor privilégio (ADR 0008, ADR 0012, ADR 0013, ADR 0015). Três restrições práticas moldam a arquitetura:

- Um turno completo da API (`POST /tarefas/{id}/mensagens`) aciona o Bedrock e até duas liquidações x402 na Base Sepolia, podendo ultrapassar o limite rígido de 29–30 segundos do API Gateway.
- A conta de estudo não libera CloudFront para hospedar o frontend com HTTPS (exigido pelo Cognito para URLs fora de `localhost`), e um NAT Gateway em VPC custaria cerca de US$ 35/mês parado.
- O CI roda `cdk synth` em runner x86_64 sem fazer deploy nem construir imagens ARM64 dentro do synth.

## Decisão

- Expor **seller**, **buyer** e **API** como funções **AWS Lambda (Node 24)** empacotadas em CJS com `esbuild` e **Lambda Function URLs**:
  - **Seller:** `AuthType.NONE` (público para qualquer cliente x402, sem Cognito).
  - **Buyer:** `AuthType.AWS_IAM`, executando sob a role `AgenticPayments-Pagamento` e acessível apenas pela role do agente (que assina pedidos `https://` com SigV4).
  - **API:** `AuthType.NONE` com timeout de 300 s, validação de access token do Cognito no código (ADR 0015) e CORS liberado para `http://localhost:5173`.
- Publicar o **agente** no **Amazon Bedrock AgentCore Runtime** (`CfnRuntime`) usando imagem `linux/arm64` enviada manualmente pela operadora a um repositório **ECR** criado pela stack, referenciada via contexto `-c tagAgente`.
- Manter o **frontend local** (`http://localhost:5173`) apontando para a API e o Cognito na AWS; o funcionamento com serviços locais desligados é verificado diretamente na API publicada na AWS.
- Na role `AgenticPayments-Pagamento`, conceder confiança à Lambda do buyer (`lambda.amazonaws.com` com `aws:SourceArn`), mantendo `-c pagadorLocal` opcional durante testes e removendo-o no deploy final.

## Alternativas consideradas

- **API Gateway HTTP/REST API na frente da API:** limita respostas síncronas a 29–30 segundos, exigindo alterar o contrato da API para streaming ou processamento assíncrono.
- **Buyer em VPC privada + NAT Gateway:** adiciona complexidade e custo fixo mensal alto para uma conta de estudo, sem vantagem sobre `AuthType.AWS_IAM` com SigV4.
- **`DockerImageAsset` no `cdk synth`:** exigiria Docker com emulação ARM64 durante o `cdk synth` no CI.
- **Hospedar o frontend em S3 Website ou Lambda estática:** S3 Website não oferece HTTPS (incompatível com callback do Cognito fora de `localhost`); manter o frontend local simplifica a stack e atende à restrição de ausência de CloudFront.

## Consequências

- A API suporta turnos de até 290 s (timeout da Lambda em 300 s) sem alterar o contrato `contrato/api.json`.
- Nenhuma VPC ou NAT Gateway é necessária; o custo parado fica restrito à chave KMS (~US$ 1/mês) e ao armazenamento mínimo de uma imagem no ECR.
- O deploy manual acontece em duas etapas documentadas (1: stack base + ECR e `docker push` ARM64; 2: stack completa com `-c sellerPayTo` e `-c tagAgente`).
- A verificação do frontend no navegador usa a API real na AWS a partir de `http://localhost:5173`, enquanto a CLI/API prova o funcionamento com zero processos locais.

## Emenda — 2026-12-15

A trust policy da role `AgenticPayments-Pagamento` não usa `aws:SourceArn`, porque a documentação do Lambda não prevê essa chave para a role de execução, e uma condição não suportada impediria a função de assumir a role. A role confia em `lambda.amazonaws.com`, e a política dela nega `kms:Sign` a qualquer Lambda que não seja a do buyer, pela chave [`lambda:SourceFunctionArn`](https://docs.aws.amazon.com/lambda/latest/dg/permissions-source-function-arn.html). Sem `pagadorLocal`, a negação vale também para qualquer chamada feita fora de uma Lambda.

Limite: quem administra a conta ainda consegue mudar essa política, como já registrado em `infra/README.md`.
