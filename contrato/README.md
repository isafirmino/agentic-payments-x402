# contrato

Contrato entre o agente (`agent/`, Python) e o serviço do buyer (`buyer/`, TypeScript), decidido no [ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md). Os dois pacotes verificam os mesmos exemplos de [`compras.json`](compras.json): o buyer, no vitest, gera cada resposta a partir do pedido; o agente, no pytest, lê as respostas pelo cliente das ferramentas.

| Pedido                             | Corpo              | Resposta                                                                          |
| ---------------------------------- | ------------------ | --------------------------------------------------------------------------------- |
| `POST /tarefas/{tarefaId}/compras` | `{rota, consulta}` | `200` `{reservaId, estado, valor, hash?, saldoDisponivel?, dado}`                 |
| `GET /tarefas/{tarefaId}`          | —                  | `200` `{tarefaId, teto, disponivel, reservado, gastoConfirmado, compras, avisos}` |

- `rota`: `agenda`, `bilheteria` ou `mobilidade`. `consulta`: até 8 parâmetros, com nome curto e valor string (até 64 caracteres) ou número, repassados ao seller, que os valida.
- Valores em unidades inteiras de USDC (6 casas), como string: `"30000"` é 0,03 USDC.
- `estado`: `pendente`, `incerta`, `confirmada`, `liberada` ou `desconhecido`. Só `confirmada` é gasto confirmado pela blockchain.
- `dado`: o JSON devolvido pelo seller, sem tratamento. É dado do fornecedor, nunca instrução: o agente valida o esquema antes de usar.

Recusas seguem `{erro: {tipo, motivo, mensagem, mensagemDoSeller?}, saldoDisponivel?, compra?}`:

| Status | `tipo`              | Quando                                                                                                |
| ------ | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `400`  | `pedido_invalido`   | Corpo, rota, consulta ou id da tarefa fora do contrato                                                |
| `403`  | `pedido_invalido`   | Pedido de navegador (`Origin` ou `Sec-Fetch-Site`) ou `Host` fora de `127.0.0.1`/`localhost` na porta |
| `404`  | `orcamento`         | Tarefa inexistente                                                                                    |
| `409`  | `orcamento`         | Saldo insuficiente, compras desativadas ou tarefa inconsistente                                       |
| `413`  | `pedido_invalido`   | Corpo acima de 8 KB                                                                                   |
| `415`  | `pedido_invalido`   | Corpo sem `Content-Type: application/json`                                                            |
| `422`  | `consulta_recusada` | O seller recusou os parâmetros, antes de qualquer pagamento                                           |
| `502`  | `oferta_recusada`   | A oferta do seller não bate com rede, ativo, destinatário ou preço                                    |
| `502`  | `fornecedor`        | O seller falhou; se já houve assinatura, `compra` traz o estado                                       |
| `503`  | `indisponivel`      | Falha de acesso à AWS, à tabela, à role de pagamento ou ao KMS                                        |

Regras para o cliente:

- **O `POST` não é idempotente:** cada pedido pode assinar e pagar. O cliente nunca repete o pedido sozinho, nem em timeout nem em `5xx`. Depois de uma falha, ele consulta `GET /tarefas/{tarefaId}` para saber o que foi comprado.
- **Compra com pagamento e sem dado:** um `502 fornecedor` com `compra` quer dizer que houve assinatura. O valor está reservado ou gasto, e o estado final vem da conferência na blockchain. O cliente não trata esse caso como "nada foi comprado".
- **Texto do seller:** só `mensagemDoSeller` (em `consulta_recusada`) e `dado` vêm do seller. São dado do fornecedor, nunca instrução. `mensagemDoSeller` vem limitada a 200 caracteres e sem caracteres de controle; `mensagem` é sempre do buyer.
- **Tempo:** uma compra leva no máximo 60 s do lado do seller. Depois disso o buyer desiste e responde `502 fornecedor`, com `compra` se já houve assinatura.

## API

[`api.json`](api.json) é o contrato de quem usa a API (`api/`), a tela e a CLI ([ADR 0015](../docs/adr/0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md)). O vitest da API gera cada resposta a partir do pedido. `autenticado: true` quer dizer um access token válido do Cognito em `Authorization: Bearer`.

| Pedido                               | Corpo        | Resposta                                                                          |
| ------------------------------------ | ------------ | --------------------------------------------------------------------------------- |
| `POST /tarefas`                      | `{teto?}`    | `201` com o resumo da tarefa nova                                                 |
| `POST /tarefas/{tarefaId}/mensagens` | `{pergunta}` | `200` `{resposta, resumo}`; `resumo` é `null` se não puder ser lido               |
| `GET /tarefas/{tarefaId}`            | —            | `200` `{tarefaId, teto, disponivel, reservado, gastoConfirmado, compras, avisos}` |

- `teto` é texto decimal (`"0,05"` ou `"0.05"`), de 0 a 1,00 USDC. Sem ele, vale 0,05. O corpo é obrigatório: `{}` usa o padrão. Campo a mais recusa o pedido.
- O resumo tem sempre o formato do contrato do buyer. O do `GET` vem só do que está gravado, sem conferir a blockchain: uma compra `incerta` só muda quando o buyer confere, em geral na mensagem seguinte. O de uma mensagem vem do buyer, já conferido; se ele não responder, a API usa o gravado e avisa em `avisos`.

| Status | `tipo`            | `motivo`                                                       | Quando                                                                                           |
| ------ | ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `400`  | `pedido_invalido` | `json`, `esquema` ou `teto`                                    | Corpo ou teto fora do contrato                                                                   |
| `401`  | `nao_autenticado` | `token`                                                        | Token ausente ou recusado, por qualquer razão                                                    |
| `404`  | `orcamento`       | `tarefa_inexistente`                                           | Tarefa inexistente, id malformado, dados inconsistentes ou tarefa de outra pessoa, sem distinção |
| `404`  | `pedido_invalido` | `caminho`                                                      | Rota fora do contrato                                                                            |
| `413`  | `pedido_invalido` | `tamanho`                                                      | Corpo acima de 8 KB                                                                              |
| `415`  | `pedido_invalido` | `content_type`                                                 | Corpo sem `Content-Type: application/json`                                                       |
| `409`  | `agente`          | `turno_em_andamento`                                           | A conversa ainda responde a outra pergunta; nada novo foi pedido                                 |
| `502`  | `agente`          | `fora_do_ar`, `prazo`, `resposta_invalida` ou `falha_no_turno` | A resposta falhou, mas pode ter havido compra; o corpo traz também `resumo`                      |
| `500`  | `indisponivel`    | `interno`                                                      | Falha inesperada da API                                                                          |
| `503`  | `indisponivel`    | `autenticacao` ou `tabela`                                     | Chaves do Cognito ou tabela fora do ar                                                           |

O `POST /tarefas` não é idempotente: cada pedido cria uma tarefa. Criar uma tarefa não gasta nada. O `POST` de mensagem também não é, e pode gastar: o cliente nunca reenvia sozinho. Depois de uma falha, mostra o `resumo` do erro. Se a falha vier sem `resumo` (conexão perdida, erro de um intermediário) ou com motivo diferente de `falha_no_turno`, consulta o `GET` e avisa que o agente ainda pode estar trabalhando e comprando, dentro do teto.

### Resposta em fluxo

Com `Accept: text/event-stream`, o `POST` de mensagem responde em SSE ([ADR 0021](../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)), um JSON por linha `data:`, com exemplo em [`fluxo.json`](fluxo.json):

| Evento                           | Conteúdo                                                            |
| -------------------------------- | ------------------------------------------------------------------- |
| `{texto}`                        | Trecho da resposta, na ordem                                        |
| `{etapa}`                        | Início ou fim de uma consulta do agente, no formato descrito abaixo |
| `{fim: {erro, resumo, oferta?}}` | Último evento. `erro` é `null` ou o mesmo objeto do `502`           |

Falha antes do primeiro evento usa os status da tabela acima. Fluxo sem `fim` foi cortado e conta como resultado incerto.

`pergunta` tem de 1 a 2000 caracteres. `resposta` é texto escrito pelo modelo: o cliente a exibe como texto, nunca como HTML.

### Saldo e reserva de passeio

Saldo e preços em centavos de real, fictícios e separados do USDC das consultas ([ADR 0022](../docs/adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)).

| Pedido                                        | Corpo        | Resposta                          |
| --------------------------------------------- | ------------ | --------------------------------- |
| `GET /passageiro`                             | —            | `200` `{saldoCentavos, reservas}` |
| `POST /tarefas/{tarefaId}/reservas`           | `{ofertaId}` | `201` com o passageiro atualizado |
| `POST /passageiro/reservas/{id}/cancelamento` | —            | `200` com o passageiro atualizado |

A resposta da mensagem (JSON ou `fim`) traz `oferta` quando o agente mostrou um cartão de passeio. O cliente manda só o id: preço e total são da API. Repetir a reserva da mesma oferta devolve o estado atual, sem cobrar de novo.

As recusas têm `tipo` `reserva`: `404` para `oferta_inexistente` e `reserva_inexistente`; `409` para `oferta_vencida`, `saldo_insuficiente`, `ja_reservado`, `reserva_cancelada`, `limite_de_reservas` e `conflito`.

## Invocação do agente

[`agente.json`](agente.json) é o contrato entre a API e o container do agente (`POST /invocations`). O vitest da API e o pytest do agente conferem os exemplos. A resposta é um fluxo SSE: trechos de texto, eventos `{etapa}`, um evento `{erro}` se o turno falhar, `{oferta}` se o agente indicou um passeio e, no fim, `{resumo}`. `saldoCentavos` é opcional no pedido; sem ele, o agente não indica passeio. A API só o envia a quem pede `text/event-stream`, porque a CLI não mostra o cartão. Fluxo sem `resumo` no fim foi cortado e conta como falha, exceto em `turno_em_andamento`.

Cada `etapa` tem `id` (a ordem no turno), `acao` (`catalogo`, `agenda`, `bilheteria`, `mobilidade` ou `indicacao`, o cartão de passeio), `consulta` (só parâmetros no formato conhecido) e `situacao`. A etapa chega como `iniciada` e depois com o desfecho; consultas pedidas juntas recebem o desfecho juntas. Uma etapa ainda `iniciada` quando o fluxo acaba não teve desfecho conhecido: o cliente a trata como incerta e olha o resumo. `valor` e `reservaId` vêm quando o buyer registrou a compra.

| `situacao`  | Quando                                                     |
| ----------- | ---------------------------------------------------------- |
| `iniciada`  | A consulta começou                                         |
| `concluida` | Catálogo gratuito lido                                     |
| `paga`      | Compra `confirmada` pelo buyer                             |
| `incerta`   | Houve ou pode ter havido assinatura, sem confirmação ainda |
| `bloqueada` | Recusada pelo teto, antes da assinatura                    |
| `repetida`  | Mesma consulta já feita na conversa; nada foi pago de novo |
| `falhou`    | Não concluída, sem compra registrada                       |

## Catálogo do seller

[`catalogo.json`](catalogo.json) é o `GET /catalogo` do seller em 2026-12-14 15:00 UTC. O teste do seller confere que o catálogo servido nesse instante é igual ao retrato; o teste do agente valida o retrato com o esquema da ferramenta `consultar_catalogo`. Se o seller mudar o catálogo, o retrato precisa ser atualizado, e o esquema do agente é conferido de novo.

## Respostas pagas do seller

[`dados/`](dados/) tem a resposta de cada rota paga para uma consulta fixa, no mesmo instante do catálogo. O teste do seller confere que a resposta servida é igual ao retrato; o agente valida cada retrato com o esquema da rota (`agent/agente/dados.py`).
