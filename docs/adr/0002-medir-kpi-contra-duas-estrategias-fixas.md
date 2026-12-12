# 0002 — Medir o KPI contra duas estratégias fixas

Status: aceita

Data: 2026-12-12

## Contexto

A apresentação pede um KPI de negócio acompanhado do cenário de partida até o resultado com o agente, nos mesmos casos. Para a trilha Viagens, o KPI escolhido é o percentual de roteiros que dão certo: tipo pedido, vagas para o grupo, horário alcançável e preço dentro do orçamento (`docs/requisitos.md`, seção 7).

Faltava definir o "cenário de partida". O primeiro rascunho, uma pessoa escolhendo a primeira sessão da agenda sem ver vagas, foi rejeitado na Mob Elaboration por não ser realista. O ponto do desafio não é a pessoa comprando ingresso, e sim o agente decidindo **quando vale pagar** por um dado mais caro e mais atual.

## Decisão

O agente é comparado com duas estratégias fixas, sem inteligência, nos mesmos 20 casos simulados:

| Estratégia | Como decide | O que mede |
|---|---|---|
| **Só agenda** | Nunca paga o dado caro: escolhe a primeira sessão do tipo pedido depois do horário de saída, usando apenas a agenda | O **KPI** (roteiros que dão certo) |
| **Sempre tudo** | Compra agenda, bilheteria e trajeto em todo pedido | O **gasto** em USDC de teste |

A agenda segue o enunciado e **não informa vagas**.

## Alternativas consideradas

- **Pessoa escolhendo sem ver vagas:** rejeitada por não ser realista e por tornar a comparação fácil demais para o agente.
- **Agenda com vagas de ontem:** comparação mais justa que a anterior, mas acrescenta à agenda uma informação que o enunciado atribui só à bilheteria.
- **Só a comparação com "sempre tudo":** mostraria economia, mas não mostraria o ganho de acerto em relação a quem decide só com o dado barato.

## Consequências

- A história da apresentação fica: o agente acerta tanto quanto quem compra tudo, gastando menos, e acerta mais que quem decide só com o dado barato.
- As duas estratégias fixas precisam ser implementadas como rotinas simples, para gerar os números nos mesmos casos.
- Os 20 casos precisam cobrir situações em que cada fornecedor faz diferença; caso contrário, a comparação perde sentido.
