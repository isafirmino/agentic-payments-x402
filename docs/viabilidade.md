# Viabilidade econômica

Simulação de um endpoint na Base Mainnet: a **bilheteria** (`GET /bilheteria/cotacoes`), a 0,03 USDC por consulta. Nenhum pagamento real foi feito: a demo usa a Base Sepolia.

Região: `us-east-1`. Preços consultados em 15/12/2026. 1 USDC = US$ 1. Impostos e créditos da AWS ficam de fora.

## Resultado

|                                      | 100 consultas por mês | 10.000 consultas por mês |
| ------------------------------------ | --------------------- | ------------------------ |
| Receita do seller                    | US$ 3,00              | US$ 300,00               |
| Custo do seller                      | US$ 5,20              | US$ 34,27                |
| **Resultado do seller**              | **−US$ 2,20**         | **+US$ 265,73**          |
| **Preço de equilíbrio por consulta** | **US$ 0,0520**        | **US$ 0,0034**           |
| Custo do buyer                       | US$ 7,76              | US$ 676,96               |
| **Custo do buyer por roteiro**       | **US$ 0,0776**        | **US$ 0,0677**           |

- **Seller:** a 0,03 USDC, deixa de ter prejuízo a partir de **179 consultas por mês**.
- **Buyer:** gasta mais com o modelo (US$ 0,0352) do que com a consulta (US$ 0,03). Precisa cobrar pelo menos o custo por roteiro, em assinatura ou comissão sobre o passeio; hoje o projeto não cobra nada.

## Hipóteses

| Hipótese                | Valor                                               | Origem                                                            |
| ----------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Volumes                 | 100 e 10.000 por mês                                | Os mesmos do exemplo do enunciado                                 |
| Custo fixo de dados     | US$ 5 por mês                                       | Exemplo do enunciado; os dados do projeto são fictícios           |
| Custo variável de dados | US$ 0,002 por consulta                              | Exemplo do enunciado                                              |
| Compras por roteiro     | 1 bilheteria                                        | Só este endpoint está na conta; as outras rotas são pagas à parte |
| Lambda do seller        | 2 chamadas (402 e paga), 3,2 s no total, 512 MB     | Memória do projeto; tempo suposto                                 |
| Lambda do buyer         | 1 chamada, 5 s, 1.024 MB                            | Memória do projeto; tempo suposto                                 |
| Modelo                  | 30.000 tokens de entrada e 400 de saída por roteiro | Estimativa, explicada abaixo                                      |
| AgentCore               | 5 s de CPU e 15 min de 0,5 GB por roteiro           | Suposto, contando a sessão ociosa                                 |
| DynamoDB                | 10 escritas e 10 leituras por roteiro               | Suposto                                                           |

**Tokens:** uma conversa com catálogo, bilheteria, trajeto e cartão faz 5 chamadas ao modelo e envia cerca de 88 mil caracteres, contados no projeto com um modelo falso. A 3 caracteres por token, são cerca de 29 mil tokens, arredondados para 30 mil. Não é o consumo medido no Bedrock.

## Preços usados

| Item                        | Preço                                                                                        | Fonte                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Facilitador CDP             | 1.000 liquidações grátis por mês, depois US$ 0,001; verificar é grátis e o gás está incluído | [CDP](https://docs.cdp.coinbase.com/x402/core-concepts/facilitator)   |
| Lambda                      | US$ 0,20 por milhão de chamadas e US$ 0,0000166667 por GB-s                                  | [AWS Lambda](https://aws.amazon.com/lambda/pricing/)                  |
| KMS                         | US$ 1 por chave ao mês e US$ 0,15 por 10.000 assinaturas                                     | [AWS KMS](https://aws.amazon.com/kms/pricing/)                        |
| Claude Haiku 4.5            | US$ 1,10 por milhão de tokens de entrada e US$ 5,50 de saída                                 | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| AgentCore Runtime (v2, Arm) | US$ 0,1276 por vCPU-hora e US$ 0,0169 por GB-hora                                            | [AgentCore](https://aws.amazon.com/bedrock/agentcore/pricing/)        |
| DynamoDB                    | US$ 0,625 por milhão de escritas e US$ 0,125 de leituras                                     | [DynamoDB](https://aws.amazon.com/dynamodb/pricing/on-demand/)        |

Limites das fontes:

- **Lambda:** o valor é o de x86. O projeto usa Arm, cujo preço não apareceu no texto da página.
- **KMS:** o preço por assinatura vem do exemplo da AWS com chave ECC 256. A página não cita a curva do projeto (secp256k1).
- **Claude:** preço base de US$ 1 e US$ 5 mais 10% do endpoint regional. A tabela do Bedrock não pôde ser lida.
- **AgentCore e DynamoDB:** os valores vêm da tabela geral e dos exemplos das páginas.
- As franquias gratuitas da AWS foram ignoradas. A do facilitador foi usada, como no enunciado.

## Custos do seller

|                  | 100               | 10.000                   |
| ---------------- | ----------------- | ------------------------ |
| Dados, fixo      | US$ 5,00          | US$ 5,00                 |
| Dados, variável  | US$ 0,20          | US$ 20,00                |
| AWS (Lambda)     | menos de US$ 0,01 | US$ 0,27                 |
| Liquidação (CDP) | US$ 0,00          | 9.000 × 0,001 = US$ 9,00 |
| **Total**        | **US$ 5,20**      | **US$ 34,27**            |

Preço de equilíbrio = custo total ÷ consultas. Os logs e a saída de dados são de poucos KB por consulta e ficaram de fora.

## Custos do buyer

|                     | 100          | 10.000         |
| ------------------- | ------------ | -------------- |
| Consultas           | US$ 3,00     | US$ 300,00     |
| Inferência (Claude) | US$ 3,52     | US$ 352,00     |
| Custódia (KMS)      | US$ 1,00     | US$ 1,15       |
| AgentCore           | US$ 0,23     | US$ 22,90      |
| Lambda e DynamoDB   | US$ 0,01     | US$ 0,91       |
| **Total**           | **US$ 7,76** | **US$ 676,96** |

## Facilitador e liquidação própria

A demo liquida pelo PayAI na Base Sepolia ([ADR 0017](adr/0017-liquidar-pelo-facilitador-do-payai.md)). A simulação usa o CDP, que tem preço publicado para a Base Mainnet e é a referência do enunciado. Com ele, o gás não entra na conta. Na liquidação própria, o seller trocaria essa taxa pelo [gás da L2 e pela publicação na L1](https://docs.base.org/specifications/transactions/network-fees), que variam com a rede; essa alternativa não foi calculada.

## O que a conta mostra

Com pouco volume, o custo fixo domina e o seller perde dinheiro. Com mais volume, ele se dilui e sobra a maior parte do preço. No buyer, o maior custo é o modelo: mandar menos texto por chamada economiza mais do que negociar o preço da consulta.
