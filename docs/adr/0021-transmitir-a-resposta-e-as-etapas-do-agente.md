# 0021 — Transmitir a resposta e as etapas do agente

Status: aceita

Data: 2026-12-15

## Contexto

Um turno pode levar minutos, entre o modelo e até duas compras confirmadas na blockchain. A API juntava tudo e respondia de uma vez: a pessoa via só uma espera, e as decisões de compra do agente, que são o centro do projeto, apareciam apenas no resumo do fim.

## Decisão

Esta decisão altera o ADR 0020, que mantinha a resposta da API sem streaming.

- O agente emite, no fluxo SSE que já tinha, um evento `etapa` quando começa cada ferramenta e quando recebe o resultado dela: o que consultou, a situação (`paga`, `incerta`, `bloqueada`, `repetida`...) e, se houve compra, o valor e o id da reserva.
- **A etapa é montada por código, a partir da resposta do buyer, e nunca do texto do modelo.** `paga` só aparece com a compra `confirmada` pelo buyer. Os parâmetros da consulta, que o modelo escolhe, só passam se estiverem no formato conhecido.
- `POST /tarefas/{id}/mensagens` responde em SSE a quem pede `Accept: text/event-stream`. Sem esse cabeçalho, a resposta continua sendo um JSON único, e a CLI não muda.
- O último evento traz o resumo do buyer, que continua sendo a fonte do gasto. Fluxo sem ele foi cortado: o cliente consulta o `GET` e nunca reenvia a pergunta.
- A Function URL da API passa a `RESPONSE_STREAM`.

## Alternativas consideradas

- **WebSocket:** pede outro serviço e controle de conexão, sem ganho para uma resposta em sentido único.
- **Consultar o resumo de tempos em tempos:** mostraria as compras, mas não o texto, o catálogo gratuito nem as compras bloqueadas.
- **Pedir ao modelo que narre as etapas:** ele poderia descrever uma compra que não houve.

## Consequências

- Depois do primeiro trecho, o status já foi enviado: a falha vem no evento final, e não num `502`. Antes dele, os status são os mesmos.
- Agente e API precisam ser publicados juntos: a API anterior recusa o evento `etapa`.
- O texto parcial é do modelo e é exibido como texto puro.
