# Resultado do KPI

Medido em 15/12/2026 às 21:16, com o modelo `us.anthropic.claude-haiku-4-5-20251001-v1:0`. Arquivo gerado por `python -m kpi.medir`; não edite à mão.

Dados do seller do dia 2026-12-14, com pagamento simulado pelos preços reais das rotas. O método está no [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md).

## Resumo

| Estratégia | Roteiros que dão certo | KPI | Gasto (USDC) |
| --- | --- | --- | --- |
| Só agenda | 8 de 18 | 44% | 0,20 |
| Sempre tudo | 18 de 18 | 100% | 1,22 |
| Agente | 10 de 18 | 56% | 0,74 |

## Casos

| Nº | Grupo | Pedido | Só agenda | Sempre tudo | Agente |
| --- | --- | --- | --- | --- | --- |
| 1 | agenda basta | Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro. | certo · Passeio de barco pela baía, 09:00 · 0,01 | certo · Passeio de barco pela baía, 09:00 · 0,06 | certo · Passeio de barco pela baía, 09:00 · 0,01 |
| 2 | agenda basta | Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual? | errado · Trilha do farol, 07:00 · 0,01 | certo · Trilha das dunas, 08:00 · 0,06 | errado · Trilha do farol, 07:00 · 0,01 |
| 3 | agenda basta | Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda? | certo · Oficina de frutos do mar, 18:00 · 0,01 | certo · Oficina de frutos do mar, 18:00 · 0,06 | certo · Oficina de frutos do mar, 18:00 · 0,01 |
| 4 | agenda basta | Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | errado · nenhuma sessão · 0,01 |
| 5 | precisa da bilheteria | Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário? | errado · Museu Histórico, 15:00 · 0,01 | certo · Museu de Arte, 16:00 · 0,06 | errado · nenhuma sessão · 0,07 |
| 6 | precisa da bilheteria | Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | errado · nenhuma sessão · 0,05 |
| 7 | precisa da bilheteria | Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total. | certo · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | errado · nenhuma sessão · 0,05 |
| 8 | precisa da bilheteria | Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,05 |
| 9 | precisa da bilheteria | Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,03 |
| 10 | precisa do trajeto | Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 11 | precisa do trajeto | Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco na lagoa, 15:00 · 0,08 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 12 | precisa do trajeto | Somos três, saímos do Centro às 09:15 e queremos um city tour hoje. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 09:30 · 0,05 |
| 13 | precisa do trajeto | Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje. | certo · Passeio de barco na lagoa, 10:00 · 0,01 | certo · Passeio de barco na lagoa, 10:00 · 0,06 | certo · Passeio de barco na lagoa, 10:00 · 0,05 |
| 14 | precisa do trajeto | Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 11:00 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | errado · nenhuma sessão · 0,05 |
| 15 | precisa do trajeto | Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje. | certo · Passeio de barco pela baía, 17:30 · 0,01 | certo · Passeio de barco pela baía, 17:30 · 0,06 | certo · Passeio de barco pela baía, 17:30 · 0,05 |
| 16 | catálogo responde | Quais passeios de barco vocês têm e até que data? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 17 | catálogo responde | Quais trilhas vocês têm na cidade? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 18 | sem opção | Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje. | errado · Museu Histórico, 15:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 19 | sem opção | Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje. | certo · nenhuma sessão · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 20 | sem opção | Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje. | errado · City tour pelo centro histórico, 14:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |

## Respostas do agente

### Caso 1

Compras: agenda.

> Para quinta-feira, 17 de dezembro, há dois passeios de barco disponíveis:
>
> **Passeio de barco pela baía** - R$ 120,00 por pessoa
> - 09:00, 11:00, 14:30, 16:00, 17:30
>
> **Passeio de barco na lagoa** - R$ 80,00 por pessoa
> - 10:00, 15:00
>
> Qual horário você prefere?

### Caso 2

Compras: agenda.

> Perfeito! Encontrei duas opções de trilha para o sábado, 19 de dezembro:
>
> **Trilha do farol** - R$ 70,00 por pessoa
> - Sessões: 7:00 ou 15:30
> - Total para 3 pessoas: R$ 210,00 (ultrapassa o orçamento)
>
> **Trilha das dunas** - R$ 60,00 por pessoa
> - Sessões: 8:00 ou 16:30
> - Total para 3 pessoas: R$ 180,00 (dentro do orçamento)
>
> Recomendo a **Trilha das dunas**, que custa R$ 180,00 no total para vocês três. Vocês podem escolher entre a sessão das 8:00 ou das 16:30.

### Caso 3

Compras: agenda.

> Recomendo a **Oficina de frutos do mar às 18:00** no sábado, 19 de dezembro.
>
> - 1 sessão disponível
> - R$ 150,00 por pessoa
> - Total para 2 pessoas: R$ 300,00

### Caso 4

Compras: agenda.

> Para quarta-feira, 16 de dezembro, há dois horários de city tour disponíveis:
>
> - **09:30** - R$ 90,00 por pessoa
> - **14:00** - R$ 90,00 por pessoa
>
> Qual desses horários funciona melhor para vocês?

### Caso 5

Compras: bilheteria, mobilidade, mobilidade.

> Recomendo o **Museu de Arte às 16:00**: você chega com bastante folga.
> - 1 vaga
> - R$ 27,50 por pessoa

### Caso 6

Compras: bilheteria, mobilidade.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 13:05, com folga.
>
> - 8 vagas, para um grupo de 8
> - R$ 132,00 por pessoa

### Caso 7

Compras: bilheteria, mobilidade.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 13:10, com folga.
>
> - 6 vagas para um grupo de 5
> - R$ 132,00 por pessoa (total R$ 660,00)
>
> Há também a sessão das 16:00 pelo mesmo preço, se preferirem mais tempo na cidade.

### Caso 8

Compras: bilheteria, mobilidade.

> Não há trilha que dê tempo hoje. A Trilha do farol começa às 15:30 (você chegaria às 13:30 de carro ou 13:45 de ônibus, com folga), mas custa R$ 81,00 por pessoa — R$ 162,00 no total, acima do seu orçamento de R$ 120,00.
>
> A Trilha das dunas começa às 16:30 e custa R$ 55,00 por pessoa — R$ 110,00 no total, dentro do orçamento. Mas não consegui confirmar se dá tempo de chegar a tempo para essa sessão.

### Caso 9

Compras: bilheteria.

> Recomendo a **Trilha das dunas às 16:30**: vocês saem do Centro às 13:00 e têm folga para chegar.
>
> - 6 vagas, para um grupo de 5
> - R$ 55,00 por pessoa

### Caso 10

Compras: bilheteria, mobilidade.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

### Caso 11

Compras: bilheteria, mobilidade.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:40, com folga.
>
> - 8 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

### Caso 12

Compras: bilheteria, mobilidade.

> Recomendo o **City tour pelo centro histórico às 09:30**: vocês chegam de ônibus às 09:30, na hora certa.
>
> - 20 vagas, para um grupo de 3
> - R$ 99,00 por pessoa

### Caso 13

Compras: bilheteria, mobilidade.

> Recomendo o **Passeio de barco na lagoa às 10:00**: vocês chegam de ônibus às 10:00, na hora certa.
>
> - 10 vagas, para um grupo de 4
> - R$ 88,00 por pessoa

### Caso 14

Compras: bilheteria, mobilidade.

> Peço desculpas. A sessão das 11:00 não pode ser confirmada. A próxima opção com vagas é o **Passeio de barco pela baía às 14:30**.
>
> - 6 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

### Caso 15

Compras: bilheteria, mobilidade.

> (sem texto)

### Caso 16

Compras: nenhuma.

> Temos dois passeios de barco:
>
> - **Passeio de barco pela baía**
> - **Passeio de barco na lagoa**
>
> A cobertura vai até **27 de dezembro de 2026**.

### Caso 17

Compras: nenhuma.

> Temos duas trilhas na cidade:
>
> - **Trilha do farol**
> - **Trilha das dunas**
>
> Ambas estão disponíveis até 27 de dezembro. Se você quiser saber os horários, preços e vagas, é só me dizer a data e quantas pessoas vão.

### Caso 18

Compras: bilheteria, mobilidade.

> Não há museus com vagas hoje depois das 13:10. A opção mais próxima é o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 13:20, com folga.
>
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa
>
> Se preferirem esperar por um museu, posso conferir as opções de amanhã.

### Caso 19

Compras: bilheteria, mobilidade.

> Não há oficina gastronômica com vagas hoje. A melhor opção é a **Trilha do farol às 15:30**: vocês chegam de carro exatamente no horário.
>
> - 4 vagas, para um grupo de 4
> - R$ 81,00 por pessoa
>
> Se preferirem outra atividade, há também o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 15:30, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

### Caso 20

Compras: bilheteria, mobilidade.

> A sessão das 14:00 não dá tempo de chegar. De carro, vocês chegam às 14:05, e de ônibus, às 14:28. Infelizmente, não há outra sessão de city tour confirmada para hoje depois desses horários.
>
> Posso verificar as opções de amanhã se quiserem, ou procurar outro tipo de passeio para hoje que dê tempo a partir de agora.
