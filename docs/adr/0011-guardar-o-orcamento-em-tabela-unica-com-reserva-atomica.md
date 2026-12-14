# 0011 — Guardar o orçamento em tabela única com reserva atômica

Status: substituída em parte por ADR-0012 (permissões da role de pagamento)

Data: 2026-12-14

## Contexto

O saldo disponível de uma tarefa é o teto menos os gastos confirmados e as reservas pendentes. Compras simultâneas na mesma tarefa não podem passar do teto, e o teto não pode ser alterado depois da criação, nem por quem paga.

O DynamoDB não faz conta dentro de uma condição: não dá para exigir `teto − gasto − reservado >= valor` numa escrita. O buyer roda localmente até a Unidade 9, e a API, que vai criar tarefas, só chega na Unidade 7.

## Decisão

- Uma tabela DynamoDB, criada no CDK nesta unidade, guarda a tarefa e as reservas sob a mesma chave de partição.
- O item da tarefa mantém `disponivel`, atualizado a cada operação. Reservar é uma transação que diminui `disponivel` só se ele cobrir o valor e cria o item da reserva. Confirmar e liberar são transações que só mudam reservas pendentes ou incertas.
- O teto é gravado na criação e nunca mais escrito.
- A tarefa é criada pela credencial da operadora, no papel do backend. A role de pagamento só lê a tarefa e escreve os campos de saldo e os itens de reserva; a condição `dynamodb:Attributes` impede que ela escreva `teto` ou `usuarioId`, e por isso também não consegue criar tarefas.
- Modo sob demanda, `RemovalPolicy.DESTROY`, TTL de 90 dias e sem point-in-time recovery.

## Alternativas consideradas

- **Tabelas separadas para tarefas e reservas:** funciona com transação entre tabelas, mas a leitura de uma tarefa com as compras vira duas consultas, sem ganho.
- **Calcular o saldo somando as reservas a cada compra:** sem campo derivado, mas a soma e a escrita não são atômicas, e duas compras simultâneas passariam do teto.
- **Role de pagamento com acesso total à tabela:** mais simples, mas quem paga poderia aumentar o próprio teto.
- **Tabela só na Unidade 9:** adia o custo zero da tabela parada e impede a evidência real do bloqueio nesta unidade.
- **Point-in-time recovery ligado:** custa sem benefício para dados de teste; a evidência fica no repositório.

## Consequências

- Compras simultâneas nunca passam do teto, e a garantia vem do banco, não do código.
- O caminho de pagamento comprometido não consegue aumentar o teto: a proteção é de IAM, além do código.
- `disponivel` é um valor derivado, mantido nas mesmas transações que mudam `reservado` e `gastoConfirmado`; um teste confere que a soma sempre bate com o teto.
- Na Unidade 7, a API herda o papel de criar tarefas, e a Lambda do buyer herda as permissões da role de pagamento.
- Um `cdk destroy` apaga o histórico de tarefas; a evidência fica no repositório.
