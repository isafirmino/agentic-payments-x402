# 0009 — Usar a região us-east-1 na mesma conta do Desafio 1

Status: aceita

Data: 2026-12-13

## Contexto

A stack do CDK não fixava região nem conta; dependia das variáveis de ambiente de quem rodasse o deploy. A Unidade 4 cria o primeiro recurso pago, a chave KMS, e as unidades seguintes dependem de serviços que não existem em todas as regiões: Bedrock e AgentCore (Unidade 6), Cognito, Lambda e DynamoDB.

A usuária já tem a conta individual do Desafio 1, com perfil SSO, bootstrap do CDK em `us-east-1` e um alerta de orçamento próprio.

## Decisão

Todo o projeto usa a conta e o perfil SSO do Desafio 1, na região `us-east-1`, fixa no app do CDK. Os recursos levam a tag `projeto=agentic-payments-x402`, para separar os custos dos dois desafios na mesma conta.

## Alternativas consideradas

- **`sa-east-1` (São Paulo):** latência menor, mas sem garantia de AgentCore e com menos modelos do Bedrock.
- **`us-west-2` (Oregon):** tem os serviços, mas exigiria um bootstrap novo sem ganho.
- **Conta nova:** isolaria os custos, mas repetiria o bootstrap e a configuração de SSO e de orçamento.
- **Região por variável de ambiente:** um terminal com outra região faria o deploy no lugar errado e criaria uma segunda carteira.

## Consequências

- O deploy não depende do ambiente do terminal, e o bootstrap existente é reaproveitado.
- Os custos dos dois desafios caem na mesma fatura e nos mesmos alertas de orçamento; a tag do projeto é o que os separa no Cost Explorer.
- Se o AgentCore ou um modelo necessário não estiver em `us-east-1`, este ADR é revisto antes da Unidade 6.
