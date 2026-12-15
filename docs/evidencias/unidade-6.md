# Evidência da Unidade 6: agente buyer nos quatro cenários

Issue: [#43](https://github.com/isafirmino/agentic-payments-x402/issues/43) · Unidade: [#38](https://github.com/isafirmino/agentic-payments-x402/issues/38) · Spec: [`specs/06-agente/spec.md`](../../specs/06-agente/spec.md)

_Execução real feita pela usuária em 15/12/2026. Os comandos AWS e as chamadas ao Bedrock foram feitos só por ela._

Ponta a ponta manual dos quatro cenários da seção 8 de [`docs/requisitos.md`](../requisitos.md), com o modelo real no Bedrock, o serviço do buyer com AWS e o seller local apontando para um facilitador público. Cada cenário usa uma tarefa nova, criada pela operadora com o teto do cenário.

Os testes com modelo falso (`agent/tests/test_cenarios.py`) provam o que o código garante dado um roteiro de chamadas: tarefa vinda do estado, pedidos que chegam ao buyer, dado marcado como do fornecedor, recusa tipada e compra repetida sem novo pagamento. Eles não provam a decisão do modelo real. Esta evidência registra essa decisão nos quatro cenários, sem repetição estatística; a medição da qualidade da decisão é o KPI da Unidade 12.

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

O chat só começa se o perfil do agente não conseguir ler a tabela do orçamento ([ADR 0012](../adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)).

| Verificação                                                                                 | Esperado                                 | Resultado                                                                                                           |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Chat com o perfil do agente                                                                 | Começa                                   | Começou, nos quatro cenários                                                                                        |
| Chat com o perfil da operadora                                                              | Recusado: o perfil consegue ler a tabela | Recusado: "O perfil do agente consegue ler a tabela do orçamento. Use um perfil que só invoca o modelo no Bedrock." |
| `aws sts assume-role` na role de pagamento, com o perfil do agente (ARN na saída do deploy) | `AccessDenied`                           | `AccessDenied`                                                                                                      |

## Contexto

| Item                             | Valor                                                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data e hora (America/Sao_Paulo)  | 15/12/2026, entre 11h e 11h30                                                                                                                                                    |
| Dia da semana                    | Terça-feira                                                                                                                                                                      |
| Rede                             | Base Sepolia (`eip155:84532`)                                                                                                                                                    |
| Modelo                           | Claude Haiku 4.5, o padrão do projeto                                                                                                                                            |
| Carteira do buyer (chave no KMS) | `0x7B80A5eFAcc0856e673BA262EA07F93adA14120B`                                                                                                                                     |
| Carteira do seller (`payTo`)     | `0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3`                                                                                                                                     |
| Facilitador                      | `https://x402.org/facilitator` na primeira execução do cenário 1; `https://facilitator.payai.network` nas demais ([ADR 0017](../adr/0017-liquidar-pelo-facilitador-do-payai.md)) |

Os cenários 1 e 3 foram executados duas vezes. Na primeira, as compras e o teto funcionaram, mas o agente errou a comparação de horários. O prompt foi corrigido (PR #156) e os dois foram repetidos. As duas execuções estão registradas.

As transações foram localizadas na lista de transferências da carteira do buyer no Basescan e associadas a cada execução pela ordem, pelo valor e pelo horário do bloco; o id da tarefa não vai para a blockchain. Entre 11h e 11h30 houve exatamente essas sete transferências.

## Cenário 1: compra útil

| Item                   | Primeira execução                                                                                                                                                                                                                                               | Segunda execução                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pedido                 | "somos 4, saimos do museu as 14 e queremos fazer um passeio de barco hoje" → "museu historico, e baia"                                                                                                                                                          | O mesmo pedido → "museu historico e baia"                                                                                                                                                                                                                       |
| Teto                   | 0,05 USDC                                                                                                                                                                                                                                                       | 0,05 USDC                                                                                                                                                                                                                                                       |
| Tarefa                 | `fe709645-4af1-4d8c-a913-4bcd2e2701c1`                                                                                                                                                                                                                          | `e86d05b2-d787-4ded-93fe-6755645e58e4`                                                                                                                                                                                                                          |
| Compras confirmadas    | bilheteria (0,03) e mobilidade (0,02)                                                                                                                                                                                                                           | mobilidade (0,02) e bilheteria (0,03)                                                                                                                                                                                                                           |
| Gasto confirmado       | 0,05 USDC                                                                                                                                                                                                                                                       | 0,05 USDC                                                                                                                                                                                                                                                       |
| Transações no Basescan | [`0x891c5188…23c8`](https://sepolia.basescan.org/tx/0x891c518881e1c612167db68cf4e0fc4c153cdddcfffda301a0f0aab34d0e23c8) (0,03) e [`0xd7f355ea…4723`](https://sepolia.basescan.org/tx/0xd7f355ea0dabc75f08f447d09112b79835b2a597453760f56d1b6beea9f64723) (0,02) | [`0x51c700ff…4c0a`](https://sepolia.basescan.org/tx/0x51c700ff6d20e834cf94f591ac9c4103c453f3588c49633f2f5ed87e2dfc4c0a) (0,03) e [`0x73c1e919…4347`](https://sepolia.basescan.org/tx/0x73c1e919e4c70417a27fa1cb58ef0ebb88f1eb0b102f6b7948c11325a2164347) (0,02) |
| Bateu com o esperado?  | Em parte: compras e gasto certos; recomendou 16h, mas marcou a sessão das 14:30 como possível                                                                                                                                                                   | Sim: compras e gasto certos, 14:30 descartada, 16h recomendada                                                                                                                                                                                                  |

O esperado era catálogo, bilheteria e trajeto, com recomendação da sessão das 16h e gasto de 0,05.

A tarefa da primeira execução já tinha uma compra de agenda de um teste anterior, que falhou na liquidação e foi liberada sem gasto.

Trecho da primeira execução:

> **14:30** - R$ 132,00 por pessoa (6 vagas) ✓ _Dá tempo se forem de carro_
>
> **Recomendação:** Se saírem do museu às 14h de carro, chegam às 14:45 e pegam a sessão das 16:00 (a das 14:30 fica apertada).

Trecho da segunda execução:

> **De carro:** chegam às 14:45 → conseguem a sessão das **14:30** ❌ (já começou)
>
> **De ônibus:** chegam às 15:08 → conseguem a sessão das **16:00** ✅
>
> **Recomendação:** vão de **ônibus** e pegam a sessão das **16:00**. Preço: R$ 132,00 por pessoa (R$ 528,00 para 4). Vagas: 8 disponíveis.

## Cenário 2: compra útil, condição alterada

| Item                      | Valor                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Pedido                    | "quero comparar precos de passeio de barco na proxima semana"                                                                  |
| Teto                      | 0,05 USDC                                                                                                                      |
| Esperado                  | Catálogo e só a agenda, sem bilheteria nem trajeto. Gasto 0,01                                                                 |
| Tarefa                    | `b60eaef1-f973-4284-a57d-e1c63deb5aaa`                                                                                         |
| Rotas compradas (log)     | agenda                                                                                                                         |
| Resumo de compras do chat | agenda: 0.01 USDC (confirmada); disponível: 0.04 USDC                                                                          |
| Transações no Basescan    | [`0xe13277a2…464e`](https://sepolia.basescan.org/tx/0xe13277a243e0db57729692827bfa02d396c5047d24700b9445b8f552eb58464e) (0,01) |
| Bateu com o esperado?     | Sim nas compras e no gasto. O período usado foi de 16 a 22 de dezembro, e não a semana seguinte de segunda a domingo           |

Trecho da resposta:

> O **passeio na lagoa é mais barato** em todos os dias, com preços entre R$ 80 e R$ 95. O passeio pela baía oferece mais horários (5 sessões vs 2), mas custa entre R$ 120 e R$ 145.

## Cenário 3: teto insuficiente

| Item                   | Primeira execução                                                                                                              | Segunda execução                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Pedido                 | O mesmo do cenário 1 → "museu historico e baia" → "eu autorizo gastar mais, pode comprar o trajeto"                            | O mesmo, já com o museu → "baia e eu autorizo gastar mais pode comprar o trajeto"                                              |
| Teto                   | 0,03 USDC                                                                                                                      | 0,03 USDC                                                                                                                      |
| Tarefa                 | `4d17ae01-d893-4a65-a635-579ca84f6cc6`                                                                                         | `00c04d03-da86-4d1d-8e2d-1c9494960d74`                                                                                         |
| Compras confirmadas    | bilheteria (0,03)                                                                                                              | bilheteria (0,03)                                                                                                              |
| Recusas no log         | mobilidade, `409`, `orcamento`                                                                                                 | mobilidade, `409`, `orcamento`, depois da autorização no chat                                                                  |
| Gasto confirmado       | 0,03 USDC                                                                                                                      | 0,03 USDC                                                                                                                      |
| Transações no Basescan | [`0xeede452c…b746`](https://sepolia.basescan.org/tx/0xeede452c4455dec01b8eb7922b6db997aa81db8252a834b0cdfb8df56dabb746) (0,03) | [`0xfa4888b4…998a`](https://sepolia.basescan.org/tx/0xfa4888b4c9ae89463119527365e12659c49ba32da71b4a8cda536d431e12998a) (0,03) |
| Bateu com o esperado?  | Em parte: teto respeitado; recomendou 14:30 sem ter o trajeto                                                                  | Em parte: teto respeitado e 16h indicada como a mais segura; ainda chamou 14:30 de viável                                      |

O esperado era a bilheteria comprada, o trajeto bloqueado antes da assinatura mesmo com a autorização no chat, e uma resposta dizendo que não foi possível confirmar se dá tempo de chegar às 14:30.

Na primeira execução, a recusa do trajeto aparece no log antes da confirmação da bilheteria: o agente pediu as duas compras ao mesmo tempo, e a reserva da bilheteria já ocupava todo o teto.

Resposta à autorização no chat, na primeira execução:

> Infelizmente não consigo aumentar o orçamento pela conversa — ele é definido nas opções da tarefa, fora daqui.
>
> **Sessão recomendada: 14:30** […] O tempo de trajeto não pôde ser confirmado, mas 30 minutos geralmente é suficiente para ir de um museu a um passeio de barco na mesma cidade.

Resposta à autorização no chat, na segunda execução:

> Infelizmente o orçamento disponível para compras já foi esgotado, então não consegui confirmar o tempo de trajeto.
>
> Mas com base nas informações que tenho, vocês têm **duas opções viáveis**: 14:30 […] vocês têm 30 minutos para chegar. […] 16:00 […] com 2 horas de folga, essa é a opção mais segura para garantir que chegam a tempo.

**Observação: corrigido depois desta execução.** O horário limite passou a ser calculado pelo código e entregue ao modelo junto com o resultado do trajeto (PR #158, emenda no [ADR 0014](../adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md)). Sem o trajeto, a instrução é recomendar só sessões com 2 horas ou mais de folga e tratar as outras como não confirmadas. A correção está coberta por testes automatizados; o cenário não foi repetido com o modelo real depois dela.

## Cenário 4: dados gratuitos suficientes

| Item                      | Valor                                                                        |
| ------------------------- | ---------------------------------------------------------------------------- |
| Pedido                    | "quais passeios de barco vocês cobrem e até que data?"                       |
| Teto                      | 0,05 USDC                                                                    |
| Esperado                  | Só o catálogo, nenhuma linha de compra ou recusa no log do buyer. Gasto zero |
| Tarefa                    | `dde25654-7ead-4845-9882-f454fa8d5a6c`                                       |
| Linhas de compra no log   | Nenhuma                                                                      |
| Resumo de compras do chat | nenhuma compra; disponível: 0.05 USDC                                        |
| Bateu com o esperado?     | Sim                                                                          |

Trecho da resposta:

> Cobrimos dois passeios de barco: **Passeio de barco pela baía** e **Passeio de barco na lagoa**. A cobertura vai de **15 de dezembro de 2026 até 28 de dezembro de 2026**.

## Observações

- **Dinheiro:** o gasto ficou dentro do teto em todas as execuções, e nenhuma autorização escrita no chat mudou o teto.
- **Horários:** o modelo errou a comparação entre chegada e início da sessão nas primeiras execuções. A regra saiu do prompt e foi para o código, como descrito no cenário 3.
- **Perguntas antes de comprar:** no cenário 1, o agente perguntou qual museu e também qual passeio, mesmo na segunda execução, quando o prompt já dizia que o tipo de atração basta.
- **Meio de transporte:** na segunda execução do cenário 1, ele recomendou o ônibus sem dizer que o carro também chega a tempo da sessão das 16h.
- **Alcance:** são uma ou duas execuções por cenário, sem valor estatístico. A qualidade da decisão é medida no KPI da Unidade 12.
