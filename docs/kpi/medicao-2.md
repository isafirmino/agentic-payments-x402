# Resultado do KPI

Medido em 15/12/2026 às 21:24, com o modelo `us.anthropic.claude-haiku-4-5-20251001-v1:0`. Arquivo gerado por `python -m kpi.medir`; não edite à mão.

Dados do seller do dia 2026-12-14, com pagamento simulado pelos preços reais das rotas. O método está no [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md).

## Resumo

| Estratégia | Roteiros que dão certo | KPI | Gasto (USDC) |
| --- | --- | --- | --- |
| Só agenda | 8 de 18 | 44% | 0,20 |
| Sempre tudo | 18 de 18 | 100% | 1,22 |
| Agente | 17 de 18 | 94% | 0,72 |

## Casos

| Nº | Grupo | Pedido | Só agenda | Sempre tudo | Agente |
| --- | --- | --- | --- | --- | --- |
| 1 | agenda basta | Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro. | certo · Passeio de barco pela baía, 09:00 · 0,01 | certo · Passeio de barco pela baía, 09:00 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,01 |
| 2 | agenda basta | Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual? | errado · Trilha do farol, 07:00 · 0,01 | certo · Trilha das dunas, 08:00 · 0,06 | certo · Trilha das dunas, 08:00 · 0,01 |
| 3 | agenda basta | Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda? | certo · Oficina de frutos do mar, 18:00 · 0,01 | certo · Oficina de frutos do mar, 18:00 · 0,06 | certo · Oficina de frutos do mar, 18:00 · 0,01 |
| 4 | agenda basta | Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,01 |
| 5 | precisa da bilheteria | Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário? | errado · Museu Histórico, 15:00 · 0,01 | certo · Museu de Arte, 16:00 · 0,06 | certo · Museu de Arte, 16:00 · 0,05 |
| 6 | precisa da bilheteria | Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 7 | precisa da bilheteria | Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total. | certo · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,05 |
| 8 | precisa da bilheteria | Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | certo · Trilha das dunas, 16:30 · 0,05 |
| 9 | precisa da bilheteria | Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,03 |
| 10 | precisa do trajeto | Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 11 | precisa do trajeto | Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco na lagoa, 15:00 · 0,08 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 12 | precisa do trajeto | Somos três, saímos do Centro às 09:15 e queremos um city tour hoje. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 09:30 · 0,05 |
| 13 | precisa do trajeto | Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje. | certo · Passeio de barco na lagoa, 10:00 · 0,01 | certo · Passeio de barco na lagoa, 10:00 · 0,06 | certo · Passeio de barco na lagoa, 10:00 · 0,05 |
| 14 | precisa do trajeto | Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 11:00 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,05 |
| 15 | precisa do trajeto | Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje. | certo · Passeio de barco pela baía, 17:30 · 0,01 | certo · Passeio de barco pela baía, 17:30 · 0,06 | certo · Passeio de barco pela baía, 17:30 · 0,05 |
| 16 | catálogo responde | Quais passeios de barco vocês têm e até que data? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 17 | catálogo responde | Quais trilhas vocês têm na cidade? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 18 | sem opção | Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje. | errado · Museu Histórico, 15:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 19 | sem opção | Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje. | certo · nenhuma sessão · 0,01 | certo · nenhuma sessão · 0,06 | certo · Trilha do farol, 15:30 · 0,05 |
| 20 | sem opção | Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje. | errado · City tour pelo centro histórico, 14:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |

## Respostas do agente

### Caso 1

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **Passeio de barco pela baía às 14:30** na quinta-feira, 17 de dezembro.
>
> - 2 vagas
> - R$ 120,00 por pessoa

### Caso 2

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo a **Trilha das dunas às 08:00**: é a mais barata e cabe no seu orçamento.
>
> - R$ 60,00 por pessoa (R$ 180,00 para o grupo de 3)
> - Também há a Trilha do farol às 07:00 ou 15:30, por R$ 70,00 por pessoa (R$ 210,00 para o grupo), que passa do seu teto.

### Caso 3

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo a **Oficina de frutos do mar às 18:00** no sábado, 19 de dezembro.
>
> - 1 sessão disponível
> - R$ 150,00 por pessoa

### Caso 4

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **City tour pelo centro histórico às 14:00** na quarta-feira, 16 de dezembro.
>
> - R$ 90,00 por pessoa (R$ 450,00 para o grupo de 5)

### Caso 5

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada). Cartão de reserva: não.

> Recomendo o **Museu de Arte às 16:00**: você chega de carro às 13:40, com folga.
>
> - 1 vaga
> - R$ 27,50 por pessoa

### Caso 6

Passos: bilheteria (paga), mobilidade (falhou), catalogo (concluida), mobilidade (paga). Cartão de reserva: não.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 13:05, com folga.
>
> - 8 vagas, para um grupo de 8
> - R$ 132,00 por pessoa

### Caso 7

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 13:10, com folga.
>
> - 6 vagas, para um grupo de 5
> - R$ 132,00 por pessoa
> - Total: R$ 660,00

### Caso 8

Passos: bilheteria (paga), mobilidade (falhou), catalogo (concluida), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo a **Trilha das dunas às 16:30**: vocês chegam de carro às 13:30 ou de ônibus às 13:45, com bastante folga.
>
> - 6 vagas, para um grupo de 2
> - R$ 55,00 por pessoa (R$ 110,00 no total)

### Caso 9

Passos: bilheteria (paga), mobilidade (falhou). Cartão de reserva: não.

> Preciso confirmar: qual é o id do lugar de saída? No catálogo, há vários lugares chamados "Centro". Você saiu de qual deles?

### Caso 10

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

### Caso 11

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:40, com folga.
>
> - 8 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

### Caso 12

Passos: bilheteria (paga), mobilidade (falhou), catalogo (concluida), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **City tour pelo centro histórico às 09:30**: vocês chegam de ônibus às 09:30, na hora certa.
>
> - 20 vagas, para um grupo de 3
> - R$ 99,00 por pessoa

### Caso 13

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco na lagoa às 10:00**: vocês chegam de carro às 09:55, com folga.
>
> - 10 vagas, para um grupo de 4
> - R$ 88,00 por pessoa

### Caso 14

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 11:05, com folga.
>
> - 6 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

### Caso 15

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 17:30**: vocês chegam de carro às 17:10, com folga.
>
> - 12 vagas, para um grupo de 4
> - R$ 162,00 por pessoa

### Caso 16

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos dois passeios de barco:
>
> - **Passeio de barco pela baía**
> - **Passeio de barco na lagoa**
>
> A cobertura vai até **27 de dezembro de 2026**.

### Caso 17

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos duas trilhas na cidade:
>
> - **Trilha do farol**
> - **Trilha das dunas**
>
> Quer saber os horários, preços ou detalhes de alguma delas?

### Caso 18

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga). Cartão de reserva: não.

> Não há museus com vagas depois das 13:10. A melhor opção é o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 13:20, com folga.
>
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa

### Caso 19

Passos: bilheteria (paga), mobilidade (falhou), catalogo (concluida), mobilidade (paga). Cartão de reserva: não.

> Não há oficina gastronômica com vagas hoje. Recomendo a **Trilha do farol às 15:30**: vocês chegam de carro às 15:10, com folga.
>
> - 4 vagas, para um grupo de 4
> - R$ 81,00 por pessoa

### Caso 20

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou). Cartão de reserva: não.

> A sessão das 14:00 não dá tempo de chegar pelo ônibus (chegada às 14:28). De carro, vocês chegam às 14:05, que é depois do início da sessão. Infelizmente, não há opção confirmada de city tour hoje que dê tempo de chegar a partir do píer do Passeio de barco pela baía.
