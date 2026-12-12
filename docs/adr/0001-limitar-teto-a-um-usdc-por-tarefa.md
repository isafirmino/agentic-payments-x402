# 0001 — Limitar o teto a 1,00 USDC de teste por tarefa

Status: aceita

Data: 2026-12-12

## Contexto

O enunciado define que o teto de gasto é configurado antes da execução (Opções avançadas ou CLI), sugere 0,05 USDC de teste como padrão e diz que zero desativa as compras. Ele não define um valor máximo.

Sem máximo, um erro de digitação (5 em vez de 0,05) ou um valor alto configurado por engano permitiria que uma única tarefa gastasse o saldo inteiro da carteira. As três rotas somam 0,06 por pedido, então uma tarefa legítima nunca precisa de muito mais que isso.

## Decisão

O backend aceita tetos de **0 a 1,00 USDC de teste** por tarefa e recusa qualquer valor acima. O padrão continua 0,05.

## Alternativas consideradas

- **Sem máximo:** fiel ao texto do enunciado, mas deixa a carteira exposta a um erro de configuração.
- **Máximo de 0,06 (o custo de comprar tudo uma vez):** apertado demais; impede testes com mais de uma rodada de consultas na mesma tarefa.
- **Máximo configurável por variável de ambiente:** mais flexível, mas mais uma configuração para errar; pode ser adotado depois sem mudar o contrato.

## Consequências

- Um erro de configuração custa no máximo 1,00 USDC de teste por tarefa.
- A validação do máximo fica no backend, junto das demais regras do teto; o frontend e a CLI podem avisar antes, mas não são a garantia.
- Se surgir um caso legítimo acima de 1,00, este ADR é substituído.
