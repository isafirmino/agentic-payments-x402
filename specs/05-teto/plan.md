# Plano técnico — Orçamento por tarefa

Duas frentes:
- a tabela e as permissões no CDK, em `infra/`;
- o orçamento no pacote `buyer/`: teto, preços, repositório da tarefa, ciclo da reserva e conferência na blockchain, ligados ao cliente pagador da Unidade 4 (`src/cliente.ts`).

Dependências novas do `buyer`, em versão exata e respeitando o `min-release-age=7`: `@aws-sdk/client-dynamodb` e `@aws-sdk/lib-dynamodb` 3.1185.0, a mesma versão do `client-kms`. A consulta à blockchain usa o `viem`, que já está no pacote.

Fatos a confirmar na implementação:
- semântica da condição `dynamodb:Attributes` em `UpdateItem`, `PutItem` e `TransactWriteItems` (quais nomes entram na lista: os atualizados, os da condição, as chaves);
- motivo da falha de uma transação (`CancellationReasons` com `ReturnValuesOnConditionCheckFailure`), para distinguir saldo insuficiente de tarefa inexistente sem uma leitura extra;
- assinatura exata de `authorizationState` e do evento `AuthorizationUsed` no contrato USDC da Base Sepolia, e o limite de blocos do `eth_getLogs` no RPC público;
- imagem do DynamoDB Local para o serviço do job no CI, com digest fixo.

Modelo de dados (tabela única, chave `pk`/`sk`):

| Item | `pk` | `sk` | Atributos |
|---|---|---|---|
| Tarefa | `TAREFA#<id>` | `TAREFA` | `teto`, `disponivel`, `reservado`, `gastoConfirmado`, `usuarioId`, `criadaEm`, `expiraEm` (TTL) |
| Reserva | `TAREFA#<id>` | `RESERVA#<id>` | `rota`, `valor`, `estado`, `nonce`, `validBefore`, `hash`, `criadaEm`, `atualizadaEm`, `expiraEm` |

Valores em unidades inteiras de USDC. `estado`: `pendente`, `incerta`, `confirmada` ou `liberada`.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #33 Tabela, tarefa e teto | `infra/lib/orcamento.ts`: tabela sob demanda, `DESTROY`, TTL em `expiraEm`, sem PITR (cdk-nag acknowledged); permissões da role de pagamento (`GetItem`, `Query`, `UpdateItem`, `PutItem` restritos por `dynamodb:Attributes`, sem `teto` nem `usuarioId`); saída com o nome da tabela. Testes da stack.<br>`buyer/src/teto.ts`: `parseTeto` (decimal com ponto ou vírgula, até 6 casas, 0 a 1,00) e `TETO_PADRAO`.<br>`buyer/src/tarefa.ts`: `createTarefa` e `getTarefa` no DynamoDB.<br>DynamoDB Local como serviço do job do `buyer` no CI; testes de integração pulados fora do CI se o serviço não estiver disponível.<br>README do infra com o deploy da tabela. |
| 2 | #34 Preço exato da rota | `buyer/src/precos.ts`: tabela de preços por rota; `validateOferta` recebe a rota e exige `amount` igual ao preço, no lugar do limite pelo maior preço. Teste de consistência com `seller/src/ofertas.ts`. |
| 3 | #35 Reserva antes de assinar | `buyer/src/reserva.ts`: `createReserva` em transação, com recusa tipada (`compras_desativadas`, `saldo_insuficiente`, `tarefa_inexistente`) e `releaseReserva`.<br>`createClientePagador` passa a exigir a tarefa: a reserva é o último gancho antes de assinar; falha antes da assinatura libera na hora; o `nonce` e o `validBefore` assinados são gravados na reserva.<br>Testes de concorrência no DynamoDB Local. |
| 4 | #36 Confirmar ou liberar pela blockchain | `buyer/src/blockchain.ts`: `isAutorizacaoUsada` (`authorizationState`) e `getHashDaAutorizacao` (log `AuthorizationUsed`), com RPC configurável (`BASE_SEPOLIA_RPC_URL`, só `https`).<br>`buyer/src/reserva.ts`: `confirmReserva`, `markReservaIncerta` e `reconcileReservas` (só depois de `validBefore` + 60 s; falha de RPC mantém incerta; hash pendente preenchido depois).<br>O `fetch` pagador decide o destino da reserva depois da resposta; a conferência roda antes de cada nova reserva. |
| 5 | #37 Testes do teto e evidência | Fluxo completo simulado: teto 0, teto 0,03 com bilheteria e mobilidade, compras simultâneas, tentativa de escrever o teto com a role de pagamento (teste de IAM na stack).<br>`npm run comprar` cria tarefa com o teto padrão; script novo `npm run comprar-com-teto -- <teto>` compra a bilheteria e tenta a mobilidade.<br>`docs/evidencias/unidade-5.md` e seção 5 do README (onde o teto é configurado, compra autorizada e bloqueada), com a execução real feita pela usuária. |

Os ADRs 0010 (gastos confirmados só pela blockchain) e 0011 (tabela única com reserva atômica e permissões por atributo) entram junto com esta spec.
