# Medições do KPI

Método: [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md). Casos: [`agent/kpi/casos.py`](../../agent/kpi/casos.py). Os 20 pedidos foram escritos antes da primeira medição e não mudaram.

| Medição                                              | Só agenda | Sempre tudo | Agente             | Gasto do agente |
| ---------------------------------------------------- | --------- | ----------- | ------------------ | --------------- |
| [1ª](medicao-1.md), régua original                   | 44%       | 100%        | 56% (10 de 18)     | 0,74            |
| 1ª, mesmas respostas com a régua corrigida           | 44%       | 100%        | 78% (14 de 18)     | 0,74            |
| [2ª](medicao-2.md), depois das correções (`53920d4`) | 44%       | 100%        | **94% (17 de 18)** | 0,72            |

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

## O que a segunda medição mostrou

- **Contra "só agenda":** de 44% para 94%. Nos casos 5, 6, 8, 10, 11, 14, 18 e 20, a decisão que fez diferença foi pagar a bilheteria e, quando preciso, o trajeto: a primeira sessão da agenda não tinha vagas, não dava tempo ou passava do orçamento. No caso 2, bastou comparar o preço da própria agenda com o orçamento.
- **Contra "sempre tudo":** um acerto a menos, com gasto 41% menor (0,72 contra 1,22). Para outra data, o agente comprou só a agenda; nas perguntas de catálogo, nada.
- **Erro que restou:** no caso 9, ele perguntou de qual "Centro" o grupo saía, e só existe um.

### Problemas que o KPI não mede

O KPI avalia a sessão escolhida, não cada frase da resposta. Na leitura das 20 respostas apareceram:

- **Caso 1:** informou "2 vagas" para 17/12. A agenda não traz vagas; o dado foi inventado.
- **Casos 8 e 19:** usou a hora de chegada de uma atração para outra. No 19, disse que o grupo chegaria às 15:10, com folga, para a sessão das 15:30; pelo trajeto certo, chega às 15:30, em cima da hora.
- **Cartão de reserva:** apareceu em 8 das 12 recomendações para hoje. Faltou nos casos 5, 6, 18 e 19.
- **Compra dispensável:** nos casos 5 a 8, pagou o trajeto mesmo com 2 horas ou mais de folga.

## Limite desta comparação

As regras do agente foram corrigidas a partir destes erros, e a segunda medição usa os mesmos 20 casos, uma vez cada. Ela mostra que os erros foram resolvidos, mas não prova o mesmo acerto em pedidos novos.
