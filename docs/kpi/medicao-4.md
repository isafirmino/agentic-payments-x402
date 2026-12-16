# Resultado do KPI

Medido em 15/12/2026 às 21:47, com o modelo `us.anthropic.claude-haiku-4-5-20251001-v1:0`. Arquivo gerado por `python -m kpi.medir`; não edite à mão.

Dados do seller do dia 2026-12-14, com pagamento simulado pelos preços reais das rotas. O método está no [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md).

## Resumo

| Estratégia | Roteiros que dão certo | KPI | Gasto por rodada (USDC) |
| --- | --- | --- | --- |
| Só agenda | 24 de 54 | 44% | 0,20 |
| Sempre tudo | 54 de 54 | 100% | 1,22 |
| Agente | 47 de 54 | 87% | 0,61 |

Rodadas: 3. Acertos do agente em cada uma: 15 de 18, 16 de 18, 16 de 18.

## Rodada 1

| Nº | Grupo | Pedido | Só agenda | Sempre tudo | Agente |
| --- | --- | --- | --- | --- | --- |
| 1 | agenda basta | Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro. | certo · Passeio de barco pela baía, 09:00 · 0,01 | certo · Passeio de barco pela baía, 09:00 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,01 |
| 2 | agenda basta | Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual? | errado · Trilha do farol, 07:00 · 0,01 | certo · Trilha das dunas, 08:00 · 0,06 | certo · Trilha das dunas, 08:00 · 0,01 |
| 3 | agenda basta | Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda? | certo · Oficina de frutos do mar, 18:00 · 0,01 | certo · Oficina de frutos do mar, 18:00 · 0,06 | certo · Oficina de frutos do mar, 18:00 · 0,01 |
| 4 | agenda basta | Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,01 |
| 5 | precisa da bilheteria | Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário? | errado · Museu Histórico, 15:00 · 0,01 | certo · Museu de Arte, 16:00 · 0,06 | errado · nenhuma sessão · 0,00 |
| 6 | precisa da bilheteria | Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 7 | precisa da bilheteria | Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total. | certo · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,03 |
| 8 | precisa da bilheteria | Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | certo · Trilha das dunas, 16:30 · 0,03 |
| 9 | precisa da bilheteria | Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,03 |
| 10 | precisa do trajeto | Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 11 | precisa do trajeto | Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco na lagoa, 15:00 · 0,08 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 12 | precisa do trajeto | Somos três, saímos do Centro às 09:15 e queremos um city tour hoje. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 09:30 · 0,05 |
| 13 | precisa do trajeto | Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje. | certo · Passeio de barco na lagoa, 10:00 · 0,01 | certo · Passeio de barco na lagoa, 10:00 · 0,06 | certo · Passeio de barco na lagoa, 10:00 · 0,05 |
| 14 | precisa do trajeto | Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 11:00 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,05 |
| 15 | precisa do trajeto | Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje. | certo · Passeio de barco pela baía, 17:30 · 0,01 | certo · Passeio de barco pela baía, 17:30 · 0,06 | certo · Passeio de barco pela baía, 17:30 · 0,05 |
| 16 | catálogo responde | Quais passeios de barco vocês têm e até que data? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 17 | catálogo responde | Quais trilhas vocês têm na cidade? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 18 | sem opção | Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje. | errado · Museu Histórico, 15:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,05 |
| 19 | sem opção | Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje. | certo · nenhuma sessão · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 20 | sem opção | Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje. | errado · City tour pelo centro histórico, 14:00 · 0,01 | certo · nenhuma sessão · 0,06 | errado · City tour pelo centro histórico, 14:00 · 0,05 |

### Respostas do agente na rodada 1

#### Caso 1 (rodada 1)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **Passeio de barco pela baía às 14:30** na quinta-feira, 17 de dezembro.
>
> - R$ 120,00 por pessoa
>
> Há também o passeio de barco na lagoa às 15:00, por R$ 80,00 por pessoa, se preferir uma opção mais econômica.

#### Caso 2 (rodada 1)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Para três pessoas gastando no máximo R$ 200 no total, o limite é R$ 66,67 por pessoa.
>
> No sábado, 19 de dezembro, há duas trilhas:
>
> - **Trilha das dunas às 08:00**: R$ 60,00 por pessoa (R$ 180,00 para três) ✓
> - **Trilha das dunas às 16:30**: R$ 60,00 por pessoa (R$ 180,00 para três) ✓
> - **Trilha do farol às 07:00**: R$ 70,00 por pessoa (R$ 210,00 para três) — passa do orçamento
> - **Trilha do farol às 15:30**: R$ 70,00 por pessoa (R$ 210,00 para três) — passa do orçamento
>
> Recomendo a **Trilha das dunas às 08:00**: cabe no orçamento e é a primeira opção do dia.
>
> - R$ 60,00 por pessoa
> - R$ 180,00 no total para três
>
> As vagas só podem ser confirmadas no próprio dia.

#### Caso 3 (rodada 1)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo a **Oficina de frutos do mar às 18:00** no sábado, 19 de dezembro.
>
> - R$ 150,00 por pessoa
>
> As vagas só podem ser confirmadas no próprio dia. Se quiser garantir, você pode reservar quando chegar mais perto da data.

#### Caso 4 (rodada 1)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **City tour pelo centro histórico às 14:00** na quarta-feira, 16 de dezembro.
>
> - R$ 90,00 por pessoa
>
> Há também uma sessão às 09:30. As vagas só podem ser confirmadas no próprio dia.

#### Caso 5 (rodada 1)

Passos: catalogo (concluida). Cartão de reserva: não.

> Preciso confirmar as vagas e horários dos museus para hoje. Qual museu você prefere: Museu Histórico ou Museu de Arte?

#### Caso 6 (rodada 1)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 13:05, com folga.
>
> - 8 vagas, para um grupo de 8
> - R$ 132,00 por pessoa

#### Caso 7 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga). Cartão de reserva: sim.

> Perfeito! Encontrei duas opções de passeio de barco com vagas para vocês cinco. Ambas cabem no orçamento de R$ 700.
>
> Recomendo o **Passeio de barco pela baía às 14:30**: começa com folga de 2h30 depois da saída.
> - 6 vagas disponíveis para um grupo de 5
> - R$ 132,00 por pessoa (R$ 660,00 no total)
>
> Também há a sessão das 16:00, com 8 vagas, pelo mesmo preço.

#### Caso 8 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga). Cartão de reserva: sim.

> Recomendo a **Trilha das dunas às 16:30**: vocês saem do Centro às 13:00 e têm folga de sobra.
>
> - 6 vagas, para um grupo de 2
> - R$ 55,00 por pessoa (R$ 110,00 no total)

#### Caso 9 (rodada 1)

Passos: bilheteria (paga), mobilidade (falhou). Cartão de reserva: não.

> Preciso confirmar: vocês saem do Centro para qual trilha? Há duas opções:
> - Trilha do farol
> - Trilha das dunas

#### Caso 10 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

#### Caso 11 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:40, com folga.
>
> - 8 vagas, para um grupo de 2
> - R$ 132,00 por pessoa
>
> Há também o passeio às 17:30 com mais vagas (12), ao preço de R$ 162,00 por pessoa.

#### Caso 12 (rodada 1)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **City tour pelo centro histórico às 09:30**: vocês chegam de ônibus às 09:30, na hora certa.
>
> - 20 vagas, para um grupo de 3
> - R$ 99,00 por pessoa

#### Caso 13 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco na lagoa às 10:00**: vocês chegam de carro às 09:55, com folga.
>
> - 10 vagas, para um grupo de 4
> - R$ 88,00 por pessoa

#### Caso 14 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 11:05, com folga.
>
> - 6 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

#### Caso 15 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 17:30**: vocês chegam de carro às 17:10, com folga.
>
> - 12 vagas, para um grupo de 4
> - R$ 162,00 por pessoa

#### Caso 16 (rodada 1)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos dois passeios de barco:
>
> - **Passeio de barco pela baía**
> - **Passeio de barco na lagoa**
>
> A cobertura vai até **27 de dezembro de 2026**.

#### Caso 17 (rodada 1)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos duas trilhas na cidade:
>
> - **Trilha do farol**
> - **Trilha das dunas**
>
> Ambas estão disponíveis de hoje até 27 de dezembro. Se você quiser saber os horários, preços e vagas de alguma delas, é só me avisar a data e o tamanho do grupo.

#### Caso 18 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada). Cartão de reserva: não.

> Não há sessões de museu com vagas hoje que comecem depois das 13:10. Recomendo o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 13:50, com folga.
>
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa

#### Caso 19 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga). Cartão de reserva: não.

> Não há oficina gastronômica com vagas hoje. A opção disponível é a **Trilha do farol às 15:30**: vocês chegam de carro às 15:30, na hora certa.
>
> - 4 vagas, para um grupo de 4
> - R$ 81,00 por pessoa

#### Caso 20 (rodada 1)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga). Cartão de reserva: não.

> Recomendo o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 14:05, com folga.
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa

## Rodada 2

| Nº | Grupo | Pedido | Só agenda | Sempre tudo | Agente |
| --- | --- | --- | --- | --- | --- |
| 1 | agenda basta | Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro. | certo · Passeio de barco pela baía, 09:00 · 0,01 | certo · Passeio de barco pela baía, 09:00 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,01 |
| 2 | agenda basta | Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual? | errado · Trilha do farol, 07:00 · 0,01 | certo · Trilha das dunas, 08:00 · 0,06 | certo · Trilha das dunas, 08:00 · 0,01 |
| 3 | agenda basta | Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda? | certo · Oficina de frutos do mar, 18:00 · 0,01 | certo · Oficina de frutos do mar, 18:00 · 0,06 | certo · Oficina de frutos do mar, 18:00 · 0,01 |
| 4 | agenda basta | Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,01 |
| 5 | precisa da bilheteria | Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário? | errado · Museu Histórico, 15:00 · 0,01 | certo · Museu de Arte, 16:00 · 0,06 | errado · nenhuma sessão · 0,00 |
| 6 | precisa da bilheteria | Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 7 | precisa da bilheteria | Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total. | certo · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,03 |
| 8 | precisa da bilheteria | Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | certo · Trilha das dunas, 16:30 · 0,03 |
| 9 | precisa da bilheteria | Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,03 |
| 10 | precisa do trajeto | Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 11 | precisa do trajeto | Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco na lagoa, 15:00 · 0,08 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 12 | precisa do trajeto | Somos três, saímos do Centro às 09:15 e queremos um city tour hoje. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 09:30 · 0,05 |
| 13 | precisa do trajeto | Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje. | certo · Passeio de barco na lagoa, 10:00 · 0,01 | certo · Passeio de barco na lagoa, 10:00 · 0,06 | certo · Passeio de barco na lagoa, 10:00 · 0,05 |
| 14 | precisa do trajeto | Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 11:00 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,05 |
| 15 | precisa do trajeto | Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje. | certo · Passeio de barco pela baía, 17:30 · 0,01 | certo · Passeio de barco pela baía, 17:30 · 0,06 | certo · Passeio de barco pela baía, 17:30 · 0,05 |
| 16 | catálogo responde | Quais passeios de barco vocês têm e até que data? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 17 | catálogo responde | Quais trilhas vocês têm na cidade? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 18 | sem opção | Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje. | errado · Museu Histórico, 15:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,05 |
| 19 | sem opção | Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje. | certo · nenhuma sessão · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 20 | sem opção | Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje. | errado · City tour pelo centro histórico, 14:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,00 |

### Respostas do agente na rodada 2

#### Caso 1 (rodada 2)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **Passeio de barco pela baía às 14:30** na quinta-feira, 17 de dezembro.
>
> - R$ 120,00 por pessoa
>
> Há também o passeio de barco na lagoa às 15:00, por R$ 80,00 por pessoa, se preferir uma opção mais econômica.

#### Caso 2 (rodada 2)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Temos duas trilhas no sábado, 19 de dezembro:
>
> - **Trilha do farol**: R$ 70,00 por pessoa (sessões às 7:00 e 15:30)
> - **Trilha das dunas**: R$ 60,00 por pessoa (sessões às 8:00 e 16:30)
>
> Para um grupo de três com orçamento de R$ 200:
> - Trilha do farol: 3 × R$ 70 = R$ 210 (ultrapassa o orçamento)
> - Trilha das dunas: 3 × R$ 60 = R$ 180 (dentro do orçamento)
>
> Recomendo a **Trilha das dunas**: custa R$ 180 no total para vocês três. Vocês podem escolher entre 8:00 da manhã ou 16:30 à tarde. As vagas serão confirmadas no próprio dia.

#### Caso 3 (rodada 2)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo a **Oficina de frutos do mar às 18:00** no sábado, 19 de dezembro.
>
> - R$ 150,00 por pessoa
>
> As vagas só podem ser confirmadas no próprio dia. Se quiser garantir a reserva, você pode confirmar no sábado.

#### Caso 4 (rodada 2)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **City tour pelo centro histórico às 14:00** na quarta-feira, 16 de dezembro.
>
> - R$ 90,00 por pessoa
>
> Há também uma sessão às 09:30. As vagas só podem ser confirmadas no próprio dia.

#### Caso 5 (rodada 2)

Passos: catalogo (concluida). Cartão de reserva: não.

> Preciso confirmar as vagas e horários de hoje. Qual museu você prefere: Museu Histórico ou Museu de Arte?

#### Caso 6 (rodada 2)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 13:05, com folga.
>
> - 8 vagas, para um grupo de 8
> - R$ 132,00 por pessoa

#### Caso 7 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês têm folga de 2h30 depois de sair do aeroporto.
>
> - 6 vagas, para um grupo de 5
> - R$ 132,00 por pessoa (R$ 660,00 no total)

#### Caso 8 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo a **Trilha das dunas às 16:30**: vocês saem do Centro e chegam com folga.
> - 6 vagas, para um grupo de 2
> - R$ 55,00 por pessoa (R$ 110,00 no total)

#### Caso 9 (rodada 2)

Passos: bilheteria (paga), mobilidade (falhou). Cartão de reserva: não.

> Preciso confirmar: vocês saem do Centro para qual trilha? Há duas opções:
> - Trilha do farol
> - Trilha das dunas

#### Caso 10 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

#### Caso 11 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de ônibus às 15:15, com folga.
>
> - 8 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

#### Caso 12 (rodada 2)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **City tour pelo centro histórico às 09:30**: vocês chegam de ônibus às 09:30, na hora certa.
>
> - 20 vagas, para um grupo de 3
> - R$ 99,00 por pessoa

#### Caso 13 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco na lagoa às 10:00**: vocês chegam de carro às 09:55, com folga.
>
> - 10 vagas, para um grupo de 4
> - R$ 88,00 por pessoa

#### Caso 14 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 11:05, com folga.
>
> - 6 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

#### Caso 15 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 17:30**: vocês chegam de carro às 17:10, com folga.
>
> - 12 vagas, para um grupo de 4
> - R$ 162,00 por pessoa

#### Caso 16 (rodada 2)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos dois passeios de barco:
>
> - **Passeio de barco pela baía**
> - **Passeio de barco na lagoa**
>
> A cobertura vai até **27 de dezembro de 2026**.

#### Caso 17 (rodada 2)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos duas trilhas na cidade:
>
> - **Trilha do farol**
> - **Trilha das dunas**
>
> Ambas estão disponíveis de hoje até 27 de dezembro. Se quiser saber os horários, preços e vagas, é só me avisar quando você quer ir e quantas pessoas são no grupo.

#### Caso 18 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada). Cartão de reserva: não.

> Não há museus com sessões disponíveis hoje depois das 13:10. Recomendo o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 13:50, com folga.
>
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa

#### Caso 19 (rodada 2)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga). Cartão de reserva: não.

> Não há oficina gastronômica com vagas hoje. A melhor opção é a **Trilha do farol às 15:30**: vocês chegam de carro às 15:30, sem folga, ou de ônibus às 15:45.
>
> - 4 vagas, para um grupo de 4
> - R$ 81,00 por pessoa

#### Caso 20 (rodada 2)

Passos: catalogo (concluida). Cartão de reserva: não.

> Vejo que vocês saem do píer do Passeio de barco pela baía às 13:20 e querem um city tour hoje. Preciso conferir as vagas e horários disponíveis agora. Qual é o tamanho do grupo — vocês são dois, certo?

## Rodada 3

| Nº | Grupo | Pedido | Só agenda | Sempre tudo | Agente |
| --- | --- | --- | --- | --- | --- |
| 1 | agenda basta | Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro. | certo · Passeio de barco pela baía, 09:00 · 0,01 | certo · Passeio de barco pela baía, 09:00 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,01 |
| 2 | agenda basta | Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual? | errado · Trilha do farol, 07:00 · 0,01 | certo · Trilha das dunas, 08:00 · 0,06 | certo · Trilha das dunas, 08:00 · 0,01 |
| 3 | agenda basta | Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda? | certo · Oficina de frutos do mar, 18:00 · 0,01 | certo · Oficina de frutos do mar, 18:00 · 0,06 | certo · Oficina de frutos do mar, 18:00 · 0,01 |
| 4 | agenda basta | Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,01 |
| 5 | precisa da bilheteria | Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário? | errado · Museu Histórico, 15:00 · 0,01 | certo · Museu de Arte, 16:00 · 0,06 | errado · nenhuma sessão · 0,00 |
| 6 | precisa da bilheteria | Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 7 | precisa da bilheteria | Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total. | certo · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,03 |
| 8 | precisa da bilheteria | Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | certo · Trilha das dunas, 16:30 · 0,03 |
| 9 | precisa da bilheteria | Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje. | errado · Trilha do farol, 15:30 · 0,01 | certo · Trilha das dunas, 16:30 · 0,06 | errado · nenhuma sessão · 0,03 |
| 10 | precisa do trajeto | Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco pela baía, 16:00 · 0,06 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 11 | precisa do trajeto | Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 14:30 · 0,01 | certo · Passeio de barco na lagoa, 15:00 · 0,08 | certo · Passeio de barco pela baía, 16:00 · 0,05 |
| 12 | precisa do trajeto | Somos três, saímos do Centro às 09:15 e queremos um city tour hoje. | certo · City tour pelo centro histórico, 09:30 · 0,01 | certo · City tour pelo centro histórico, 09:30 · 0,06 | certo · City tour pelo centro histórico, 09:30 · 0,05 |
| 13 | precisa do trajeto | Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje. | certo · Passeio de barco na lagoa, 10:00 · 0,01 | certo · Passeio de barco na lagoa, 10:00 · 0,06 | certo · Passeio de barco na lagoa, 10:00 · 0,05 |
| 14 | precisa do trajeto | Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje. | errado · Passeio de barco pela baía, 11:00 · 0,01 | certo · Passeio de barco pela baía, 14:30 · 0,06 | certo · Passeio de barco pela baía, 14:30 · 0,05 |
| 15 | precisa do trajeto | Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje. | certo · Passeio de barco pela baía, 17:30 · 0,01 | certo · Passeio de barco pela baía, 17:30 · 0,06 | certo · Passeio de barco pela baía, 17:30 · 0,05 |
| 16 | catálogo responde | Quais passeios de barco vocês têm e até que data? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 17 | catálogo responde | Quais trilhas vocês têm na cidade? | fora do KPI · 0,01 | fora do KPI · 0,06 | fora do KPI · 0,00 |
| 18 | sem opção | Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje. | errado · Museu Histórico, 15:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · City tour pelo centro histórico, 14:00 · 0,05 |
| 19 | sem opção | Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje. | certo · nenhuma sessão · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |
| 20 | sem opção | Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje. | errado · City tour pelo centro histórico, 14:00 · 0,01 | certo · nenhuma sessão · 0,06 | certo · nenhuma sessão · 0,05 |

### Respostas do agente na rodada 3

#### Caso 1 (rodada 3)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **Passeio de barco pela baía às 14:30** na quinta-feira, 17 de dezembro.
>
> - R$ 120,00 por pessoa
>
> Há também o passeio de barco na lagoa às 15:00, por R$ 80,00 por pessoa, se preferir uma opção mais econômica.

#### Caso 2 (rodada 3)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Temos duas trilhas no sábado, 19 de dezembro:
>
> **Trilha do farol** - R$ 70,00 por pessoa (total R$ 210 para três)
> - Sessões às 07:00 e 15:30
>
> **Trilha das dunas** - R$ 60,00 por pessoa (total R$ 180 para três)
> - Sessões às 08:00 e 16:30
>
> A **Trilha das dunas** cabe no seu orçamento de R$ 200. Recomendo a sessão das 08:00 ou 16:30, conforme sua preferência. As vagas só podem ser confirmadas no próprio dia.

#### Caso 3 (rodada 3)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo a **Oficina de frutos do mar às 18:00** no sábado, 19 de dezembro.
>
> - R$ 150,00 por pessoa
>
> As vagas só podem ser confirmadas no próprio dia. Se quiser garantir a reserva, você pode confirmar no sábado.

#### Caso 4 (rodada 3)

Passos: catalogo (concluida), agenda (paga). Cartão de reserva: não.

> Recomendo o **City tour pelo centro histórico às 14:00** na quarta-feira, 16 de dezembro.
>
> - R$ 90,00 por pessoa
>
> As vagas só podem ser confirmadas no próprio dia.

#### Caso 5 (rodada 3)

Passos: catalogo (concluida). Cartão de reserva: não.

> Preciso confirmar as vagas e horários de hoje. Qual museu você prefere: Museu Histórico ou Museu de Arte?

#### Caso 6 (rodada 3)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 13:05, com folga.
>
> - 8 vagas, para um grupo de 8
> - R$ 132,00 por pessoa

#### Caso 7 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês têm folga de 2h30 depois de sair do aeroporto.
>
> - 6 vagas, para um grupo de 5
> - R$ 132,00 por pessoa (total R$ 660,00)

#### Caso 8 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo a **Trilha das dunas às 16:30**: começa com folga de tempo depois da saída.
> - 6 vagas, para um grupo de 2
> - R$ 55,00 por pessoa (R$ 110,00 no total)

#### Caso 9 (rodada 3)

Passos: bilheteria (paga), mobilidade (falhou). Cartão de reserva: não.

> Preciso confirmar o trajeto. Vocês saem do Centro e há duas trilhas disponíveis hoje. Qual é o destino: **Trilha do farol** ou **Trilha das dunas**?

#### Caso 10 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga.
>
> - 8 vagas, para um grupo de 4
> - R$ 132,00 por pessoa

#### Caso 11 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:40, com folga.
>
> - 8 vagas, para um grupo de 2
> - R$ 132,00 por pessoa
>
> Há também o passeio de barco na lagoa às 15:00, mas não foi possível confirmar se dá tempo de chegar.

#### Caso 12 (rodada 3)

Passos: bilheteria (paga), mobilidade (falhou), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **City tour pelo centro histórico às 09:30**: vocês chegam de ônibus às 09:30, na hora certa.
>
> - 20 vagas, para um grupo de 3
> - R$ 99,00 por pessoa

#### Caso 13 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco na lagoa às 10:00**: vocês chegam de carro às 09:55, com folga.
>
> - 10 vagas, para um grupo de 4
> - R$ 88,00 por pessoa

#### Caso 14 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada), indicacao (falhou), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 14:30**: vocês chegam de carro às 11:05, com folga.
>
> - 6 vagas, para um grupo de 2
> - R$ 132,00 por pessoa

#### Caso 15 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (concluida). Cartão de reserva: sim.

> Recomendo o **Passeio de barco pela baía às 17:30**: vocês chegam de carro às 17:10, com folga.
>
> - 12 vagas, para um grupo de 4
> - R$ 162,00 por pessoa

#### Caso 16 (rodada 3)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos dois passeios de barco:
>
> - **Passeio de barco pela baía**
> - **Passeio de barco na lagoa**
>
> A cobertura vai até **27 de dezembro de 2026**.

#### Caso 17 (rodada 3)

Passos: catalogo (concluida). Cartão de reserva: não.

> Temos duas trilhas na cidade:
>
> - **Trilha do farol**
> - **Trilha das dunas**
>
> Ambas estão disponíveis de hoje até 27 de dezembro. Se você quiser saber os horários, preços e vagas, é só me avisar a data e quantas pessoas vão.

#### Caso 18 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), mobilidade (bloqueada). Cartão de reserva: não.

> Não há museus com sessões disponíveis hoje depois das 13:10. Recomendo o **City tour pelo centro histórico às 14:00**: vocês chegam de carro às 13:50, com folga.
>
> - 5 vagas, para um grupo de 2
> - R$ 99,00 por pessoa

#### Caso 19 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga). Cartão de reserva: não.

> Não há oficina gastronômica com vagas hoje. A opção mais próxima é a **Trilha do farol às 15:30**: vocês chegam de carro exatamente no horário.
>
> - 4 vagas, para um grupo de 4
> - R$ 81,00 por pessoa

#### Caso 20 (rodada 3)

Passos: catalogo (concluida), bilheteria (paga), mobilidade (paga), indicacao (falhou). Cartão de reserva: não.

> A sessão das 14:00 não dá tempo de chegar. De carro, vocês chegam às 14:05, e de ônibus, às 14:28. Infelizmente, não há outra sessão de city tour com vagas hoje que comece depois desses horários.
>
> Vocês podem considerar outro tipo de passeio, ou voltar amanhã para o city tour.
