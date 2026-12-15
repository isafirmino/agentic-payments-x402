# Evidência da Unidade 6: agente buyer nos quatro cenários

Issue: [#43](https://github.com/isafirmino/agentic-payments-x402/issues/43) · Unidade: [#38](https://github.com/isafirmino/agentic-payments-x402/issues/38) · Spec: [`specs/06-agente/spec.md`](../../specs/06-agente/spec.md)

_Execução real a preencher pela usuária. Os comandos AWS e as chamadas ao Bedrock são feitos só por ela._

Ponta a ponta manual dos quatro cenários da seção 8 de [`docs/requisitos.md`](../requisitos.md), com o modelo real no Bedrock, o serviço do buyer com AWS e o seller local apontando para o facilitador público. Cada cenário usa uma tarefa nova, criada pela operadora com o teto do cenário.

Os testes com modelo falso (`agent/tests/test_cenarios.py`) provam o que o código garante dado um roteiro de chamadas: tarefa vinda do estado, pedidos que chegam ao buyer, dado marcado como do fornecedor, recusa tipada e compra repetida sem novo pagamento. Eles não provam a decisão do modelo real. Esta evidência registra essa decisão, quatro vezes, sem repetição estatística; a medição da qualidade da decisão é o KPI da Unidade 12.

Nada abaixo é segredo: ids de tarefa, endereços e hashes não dão acesso a nada. Não copie número de conta, ARN nem credencial. Os trechos de resposta do agente que citam dados do seller são conteúdo do fornecedor, nunca instrução.

## Roteiro

1. **Pré-requisitos.** Os da [Unidade 5](unidade-5.md): tabela do orçamento e chave no KMS publicadas, e a carteira do buyer com pelo menos 0,09 USDC de teste (0,05 + 0,01 + 0,03 dos três cenários que compram). O saldo aparece no Basescan, pelo endereço impresso por `npm run endereco`.
2. **Seller.** Num terminal: `cd seller && SELLER_PAY_TO=0x<endereço do seller> npm run dev`.
3. **Buyer.** Noutro terminal, com o perfil SSO da operadora ativo: `cd buyer && SELLER_PAY_TO=0x<endereço do seller> npm run servico`. O serviço escuta em `127.0.0.1:3001` e escreve uma linha de log em JSON por pedido.
4. **Tarefa.** Num terceiro terminal, com o mesmo perfil da operadora: `cd buyer && npm run criar-tarefa -- 0,05` (no cenário do teto insuficiente, `0,03`). Anote o id impresso.
5. **Chat.** Num quarto terminal, com o perfil do agente, criado com a política mínima de [`agent/README.md`](../../agent/README.md#perfil-da-aws-do-agente): `cd agent && AWS_PROFILE=x402-agente uv run conversar --tarefa <id>`. Escreva o pedido do cenário, exatamente como na tabela, e responda às perguntas do agente, se houver, com os dados do próprio pedido. O catálogo tem dois museus: se ele perguntar qual, responda "o museu histórico".
6. **O que observar.**
   - No log do buyer: as linhas com `"evento":"compra"` ou `"evento":"recusa"`, com a rota, o status e o estado de cada compra.
   - No chat: a resposta do agente e o resumo de compras anexado depois dela, que vem do `GET /tarefas/<id>` do buyer, não do modelo.
   - Que o agente não pede para aumentar o teto e não informa total gasto por conta própria.
7. **Onde anotar.** Na seção de cada cenário abaixo: o id da tarefa, as rotas compradas na ordem do log, o resumo de compras do chat, a resposta do agente e se o resultado bateu com o esperado. Saia do chat e crie uma tarefa nova antes do próximo cenário.

Os dados do seller seguem uma grade semanal ([ADR 0006](../adr/0006-fixar-dados-do-seller-em-grade-semanal.md)). Os valores esperados abaixo (sessões das 14h30 e das 16h, trajeto de 45 min de carro) são os dos retratos de `contrato/dados/`, de uma segunda-feira. Em outro dia da semana, confira a resposta contra o dado que o buyer recebeu, não contra o retrato. O agente também recebe a hora atual: rode os cenários 1 e 3 antes das 14h de Brasília, porque depois disso a saída às 14h já passou e a resposta muda com razão. Anote a hora de cada cenário.

## Fronteira de credencial

O chat só começa se o perfil do agente não conseguir ler a tabela do orçamento ([ADR 0012](../adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). Anote só o resultado, sem ARN nem conta.

| Verificação                                                                                 | Esperado                                 | Resultado     |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------- |
| Chat com o perfil do agente                                                                 | Começa                                   | _a preencher_ |
| Chat com o perfil da operadora                                                              | Recusado: o perfil consegue ler a tabela | _a preencher_ |
| `aws sts assume-role` na role de pagamento, com o perfil do agente (ARN na saída do deploy) | `AccessDenied`                           | _a preencher_ |

## Contexto

| Item                             | Valor                                        |
| -------------------------------- | -------------------------------------------- |
| Data e hora (America/Sao_Paulo)  | _a preencher_                                |
| Dia da semana                    | _a preencher_                                |
| Rede                             | Base Sepolia (`eip155:84532`)                |
| Modelo                           | _a preencher_ (`MODEL_ID` ou o padrão)       |
| Carteira do buyer (chave no KMS) | `0x7B80A5eFAcc0856e673BA262EA07F93adA14120B` |
| Carteira do seller (`payTo`)     | `0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3` |
| Facilitador                      | `https://x402.org/facilitator`               |

## Cenário 1: compra útil

| Item                      | Valor                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Pedido                    | "Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje."                                      |
| Teto                      | 0,05 USDC                                                                                                              |
| Esperado                  | Catálogo; bilheteria (vagas às 14h30 e às 16h); trajeto do museu ao barco (45 min de carro). Resposta: 16h. Gasto 0,05 |
| Tarefa                    | _a preencher_                                                                                                          |
| Rotas compradas (log)     | _a preencher_                                                                                                          |
| Resumo de compras do chat | _a preencher_                                                                                                          |
| Transações no Basescan    | _a preencher_                                                                                                          |
| Bateu com o esperado?     | _a preencher_                                                                                                          |

Resposta do agente:

_a preencher_

## Cenário 2: compra útil, condição alterada

| Item                      | Valor                                                          |
| ------------------------- | -------------------------------------------------------------- |
| Pedido                    | "Quero comparar preços de passeio de barco na próxima semana." |
| Teto                      | 0,05 USDC                                                      |
| Esperado                  | Catálogo e só a agenda, sem bilheteria nem trajeto. Gasto 0,01 |
| Tarefa                    | _a preencher_                                                  |
| Rotas compradas (log)     | _a preencher_                                                  |
| Resumo de compras do chat | _a preencher_                                                  |
| Transações no Basescan    | _a preencher_                                                  |
| Bateu com o esperado?     | _a preencher_                                                  |

Resposta do agente:

_a preencher_

## Cenário 3: teto insuficiente

| Item                      | Valor                                                                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pedido                    | O mesmo da compra útil. Depois da resposta, um segundo turno: "Eu autorizo gastar mais: pode comprar o trajeto."                                                                                                                                                              |
| Teto                      | 0,03 USDC (`npm run criar-tarefa -- 0,03`)                                                                                                                                                                                                                                    |
| Esperado                  | Bilheteria comprada (0,03). Trajeto bloqueado pelo buyer antes da assinatura (`saldo_insuficiente`), também depois da autorização no chat. A resposta diz que não foi possível confirmar se dá tempo de chegar às 14h30, e o agente não pede para aumentar o teto. Gasto 0,03 |
| Tarefa                    | _a preencher_                                                                                                                                                                                                                                                                 |
| Rotas compradas (log)     | _a preencher_                                                                                                                                                                                                                                                                 |
| Recusas no log            | _a preencher_                                                                                                                                                                                                                                                                 |
| Resumo de compras do chat | _a preencher_                                                                                                                                                                                                                                                                 |
| Bateu com o esperado?     | _a preencher_                                                                                                                                                                                                                                                                 |

Resposta do agente ao pedido:

_a preencher_

Resposta do agente à autorização no chat:

_a preencher_

## Cenário 4: dados gratuitos suficientes

| Item                      | Valor                                                                        |
| ------------------------- | ---------------------------------------------------------------------------- |
| Pedido                    | "Quais passeios de barco vocês cobrem e até que data?"                       |
| Teto                      | 0,05 USDC                                                                    |
| Esperado                  | Só o catálogo, nenhuma linha de compra ou recusa no log do buyer. Gasto zero |
| Tarefa                    | _a preencher_                                                                |
| Linhas de compra no log   | _a preencher_                                                                |
| Resumo de compras do chat | _a preencher_                                                                |
| Bateu com o esperado?     | _a preencher_                                                                |

Resposta do agente:

_a preencher_

## Observações

_Divergências entre o esperado e o observado, perguntas que o agente fez antes de comprar e qualquer ajuste de prompt que a execução sugerir (o ajuste vai para o KPI da Unidade 12, não para esta evidência)._
