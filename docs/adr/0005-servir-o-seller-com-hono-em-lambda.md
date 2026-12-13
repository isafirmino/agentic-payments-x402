# 0005 — Servir o seller com Hono em Lambda

Status: aceita

Data: 2026-12-12

## Contexto

O seller precisa de um middleware x402 v2 e de um lugar na AWS para rodar. O x402 tem middleware oficial para Hono e para Express, com a mesma forma de configuração. O deploy é manual e acontece na Unidade 9, mas a forma de hospedagem muda o código desde a primeira task. O volume da demo é muito baixo e a conta é de estudo.

## Decisão

O seller usa **Hono** com `@x402/hono` e roda em **AWS Lambda atrás de um API Gateway HTTP API**. O mesmo app tem dois pontos de entrada: um servidor local para desenvolvimento e um handler de Lambda.

## Alternativas consideradas

- **Express:** é o exemplo mais comum da documentação, mas precisa de adaptador (`serverless-http`) no Lambda e é mais pesado no início a frio.
- **Lambda com Function URL:** é mais simples, mas não tem throttling nem log de acesso, que o cdk-nag e a proteção contra abuso pedem.
- **ECS/Fargate:** cobra por hora mesmo parado e exige rede (VPC, balanceador) desproporcional à demo.

## Consequências

- Custo praticamente zero no volume da demo.
- O código não depende de servidor HTTP próprio, e os testes chamam o app diretamente.
- O middleware consulta o facilitador na primeira requisição; no Lambda, isso acontece uma vez por início a frio.
- Se o seller passar a precisar de conexão persistente ou de processamento longo, a hospedagem precisa ser revista.
