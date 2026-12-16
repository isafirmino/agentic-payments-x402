# Medições do KPI

Método: [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md). Casos: [`agent/kpi/casos.py`](../../agent/kpi/casos.py). Os 20 pedidos foram escritos antes da primeira medição e não mudaram.

| Medição                                    | Só agenda | Sempre tudo | Agente         | Gasto do agente |
| ------------------------------------------ | --------- | ----------- | -------------- | --------------- |
| [1ª](medicao-1.md), régua original         | 44%       | 100%        | 56% (10 de 18) | 0,74            |
| 1ª, mesmas respostas com a régua corrigida | 44%       | 100%        | 78% (14 de 18) | 0,74            |

## O que a primeira medição mostrou

**Erros da régua:**

- Para passeios de hoje, só valia a sessão do cartão de reserva. Nos casos 5, 6, 7 e 9, a resposta recomendava uma sessão válida, mas sem cartão.
- Para outra data, valia o primeiro passeio citado, e não o recomendado. O caso 2 perdeu o ponto por isso; o caso 1 ganhou sem recomendar nada.
- No caso 6, o total do grupo passava do saldo de R$ 1.000,00, que não faz parte do KPI. O saldo da medição passou a R$ 10.000,00.
- O simulador não reservava o valor antes da compra, e duas compras simultâneas do caso 5 somaram 0,07 com teto de 0,05. O buyer real reserva de forma atômica e tem testes disso.

**Erros do agente:**

- Casos 1 e 4: listou os horários e perguntou qual a pessoa preferia, em vez de recomendar.
- Caso 8: não recomendou uma sessão com 3h30 de folga, por não ter comprado o trajeto dela.
- Caso 14: ofereceu a sessão certa como "próxima opção", sem recomendá-la.
- O cartão de reserva faltou em respostas corretas, e no caso 15 a resposta chegou vazia.

## Limite desta comparação

As regras do agente foram corrigidas a partir destes erros, e a medição seguinte usa os mesmos 20 casos. Ela mostra que os erros foram resolvidos, mas não prova o mesmo acerto em pedidos novos.
