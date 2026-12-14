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

## Catálogo do seller

[`catalogo.json`](catalogo.json) é o `GET /catalogo` do seller em 2026-12-14 15:00 UTC. O teste do seller confere que o catálogo servido nesse instante é igual ao retrato; o teste do agente valida o retrato com o esquema da ferramenta `consultar_catalogo`. Se o seller mudar o catálogo, o retrato precisa ser atualizado, e o esquema do agente é conferido de novo.

## Respostas pagas do seller

[`dados/`](dados/) tem a resposta de cada rota paga para uma consulta fixa, no mesmo instante do catálogo. O teste do seller confere que a resposta servida é igual ao retrato; o agente valida cada retrato com o esquema da rota (`agent/agente/dados.py`).
