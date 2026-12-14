# Plano técnico — Orçamento por tarefa

Duas frentes:
- a tabela e as permissões no CDK, em `infra/`;
- o orçamento no pacote `buyer/`: teto, preços, repositório da tarefa, ciclo da reserva e conferência na blockchain, ligados ao cliente pagador da Unidade 4 (`src/cliente.ts`).

Dependências novas do `buyer`, em versão exata e respeitando o `min-release-age=7`: `@aws-sdk/client-dynamodb` e `@aws-sdk/lib-dynamodb` 3.1185.0, a mesma versão do `client-kms`. A consulta à blockchain usa o `viem`, que já está no pacote.

Fatos a confirmar na implementação:
- motivo da falha de uma transação (`CancellationReasons` com `ReturnValuesOnConditionCheckFailure`), para distinguir saldo insuficiente de tarefa inexistente sem uma leitura extra;
- assinatura exata de `authorizationState` e do evento `AuthorizationUsed` no contrato USDC da Base Sepolia, e o limite de blocos do `eth_getLogs` no RPC público;
- imagem do DynamoDB Local no job do buyer no CI, com digest fixo (confirmado na #33: 3.3.2).

Modelo de dados (tabela única, chave `pk`/`sk`):

| Item | `pk` | `sk` | Atributos |
|---|---|---|---|
| Tarefa | `TAREFA#<id>` | `TAREFA` | `teto`, `disponivel`, `reservado`, `gastoConfirmado`, `usuarioId`, `criadaEm`, `expiraEm` (TTL) |
| Reserva | `TAREFA#<id>` | `RESERVA#<id>` | `rota`, `valor`, `estado`, `nonce`, `validBefore`, `hash`, `criadaEm`, `atualizadaEm`, `expiraEm` |

Valores em unidades inteiras de USDC. `estado`: `pendente`, `incerta`, `confirmada` ou `liberada`.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #33 Tabela, tarefa e teto | `infra/lib/orcamento.ts`: tabela sob demanda, `DESTROY`, TTL em `expiraEm`, sem PITR (cdk-nag acknowledged); permissões da role de pagamento (`GetItem`, `Query` e `UpdateItem` só na tabela, ADR 0012); saída com o nome da tabela. Testes da stack.<br>`buyer/src/teto.ts`: `parseTeto` (decimal com ponto ou vírgula, até 6 casas, 0 a 1,00) e `TETO_PADRAO`.<br>`buyer/src/tarefa.ts`: `createTarefa` e `getTarefa` no DynamoDB.<br>DynamoDB Local por `docker run` no job do `buyer` no CI; testes de integração pulados fora do CI sem `DYNAMODB_ENDPOINT`, e falhando no CI sem ele.<br>README do infra com o deploy da tabela. |
| 2 | #34 Preço exato da rota | `buyer/src/precos.ts`: tabela de preços por rota; `validateOferta` recebe a rota e exige `amount` igual ao preço, no lugar do limite pelo maior preço. Teste de consistência com `seller/src/ofertas.ts`. |
| 3 | #35 Reserva antes de assinar | `buyer/src/reserva.ts`: `createReserva` em transação, com recusa tipada (`compras_desativadas`, `saldo_insuficiente`, `tarefa_inexistente`) e `releaseReserva`.<br>`createClientePagador` passa a exigir a tarefa: a reserva é o último gancho antes de assinar; falha antes da assinatura libera na hora; o `nonce` e o `validBefore` assinados são gravados na reserva.<br>Testes de concorrência no DynamoDB Local. |
| 4 | #36 Confirmar ou liberar pela blockchain | `buyer/src/blockchain.ts`: `isAutorizacaoUsada` (`authorizationState`) e `getHashDaAutorizacao` (log `AuthorizationUsed`), com RPC configurável (`BASE_SEPOLIA_RPC_URL`, só `https`).<br>`buyer/src/reserva.ts`: `confirmReserva`, `markReservaIncerta` e `reconcileReservas` (só depois de `validBefore` + 60 s; falha de RPC mantém incerta; hash pendente preenchido depois).<br>O `fetch` pagador decide o destino da reserva depois da resposta; a conferência roda antes de cada nova reserva. |
| 5 | #37 Testes do teto e evidência | Fluxo completo simulado: teto 0, teto 0,03 com bilheteria e mobilidade, compras simultâneas, nenhuma operação do buyer escreve o teto (ADR 0012).<br>`npm run comprar` cria tarefa com o teto padrão; script novo `npm run comprar-com-teto -- <teto>` compra a bilheteria e tenta a mobilidade.<br>`docs/evidencias/unidade-5.md` e seção 5 do README (onde o teto é configurado, compra autorizada e bloqueada), com a execução real feita pela usuária. |

Os ADRs 0010 (gastos confirmados só pela blockchain) e 0011 (tabela única com reserva atômica) entram junto com esta spec; o ADR 0012 revê as permissões na #33.

## Notas da #33 para as próximas tasks

- A role de pagamento só tem `GetItem`, `Query` e `UpdateItem` ([ADR 0012](../../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). Na #35, a reserva é criada por `Update` dentro de `TransactWriteItems` (o IAM avalia cada item pela ação dele), nunca por `Put`.
- Como `Update` cria o item quando ele não existe, todo `Update` no item da tarefa leva `attribute_exists(pk)`; a criação da reserva leva `attribute_not_exists(pk)`; as transições levam `attribute_exists(pk)` e o estado esperado. Testar no DynamoDB Local que uma tarefa inexistente não ganha item-fantasma e é recusada como `tarefa_inexistente`.
- O DynamoDB Local ignora IAM. Um teste unitário intercepta os comandos do caminho de pagamento e confere que só aparecem `Get`, `Query`, `Update` e `TransactWrite` com itens `Update`.

## Notas da #34 para as próximas tasks

- O gancho `onBeforePaymentCreation` não recebe a URL da requisição (`PaymentCreationContext` só traz `paymentRequired` e `selectedRequirements`), e o `resource` da oferta vem do seller. Por isso `validateOferta` recebe o `valor`, e o cliente resolve o preço pela URL que ele mesmo chama, com `getPrecoDaRota(url, sellerUrl)`, que devolve `{ id, valor }` e exige a origem do `SELLER_URL`.
- O signer e os ganchos são criados por chamada, com o valor esperado. Na #35, a reserva entra como último gancho, grava `id` e `valor`, e precisa ser liberada também quando o signer recusa depois dela (pelo `onPaymentCreationFailure`), com teste.
- Na #35, definir um contrato de erro único para o `FetchPagador` que distinga pedido inválido (rota, tarefa), orçamento (teto) e oferta adulterada, antes que o agente da Unidade 6 dependa do formato atual.
- Requisito para a Unidade 6: a interface que o agente usa recebe o `IdOferta` e os parâmetros, e o buyer monta a URL a partir da configuração. O agente nunca entrega uma URL.

## Notas da #35 para as próximas tasks

- O `nonce` e o `validBefore` são gravados na reserva antes do `kms:Sign`. Uma reserva `pendente` sem `nonce` nunca foi assinada até aquele instante, mas a compra pode estar em andamento. Na #36, a conferência só libera uma reserva `pendente` sem `nonce` com a condição `attribute_not_exists(nonce)` na própria escrita e com idade mínima (`criadaEm` mais uma margem maior que o tempo de uma compra), nunca reaproveitando `releaseReserva` sem essas condições. Sem isso, a conferência de uma compra B liberaria a reserva de uma compra A que grava o `nonce` e assina logo depois, furando o teto.
- Uma reserva `pendente` com `nonce` e `validBefore` + 60 s vencido (o processo caiu depois de assinar, antes de marcar `incerta`) é conferida como se estivesse `incerta`.
- O `@x402/fetch` só cria um segundo pagamento na mesma chamada quando um `onPaymentResponse` devolve `recovered`. Se a #36 registrar esse gancho, nunca devolver `recovered`, ou a `Tentativa` precisa guardar uma lista de reservas.
- O item da reserva ainda não grava `atualizadaEm`; entra na #36, junto das transições.
- Se a liberação na hora falhar (por exemplo, sem acesso à tabela), a reserva fica `pendente` sem `nonce` e prende o saldo até a conferência da #36.
- `npm run comprar` já cria a tarefa com o teto padrão, porque o cliente passou a exigir tarefa. Na #37 entra o script com teto por argumento.

## Notas da #36 para as próximas tasks

- Consultas reais ao RPC público, com a compra da Unidade 4: `authorizationState` devolve verdadeiro para o `nonce` usado e falso para outro; o log `AuthorizationUsed` aparece na transação `0xc6927cc9…`, no bloco 71455621; o `eth_getLogs` recusa faixas maiores que 200 blocos; o tempo de bloco medido é 0,2 s.
- A liberação usa o tempo da blockchain: o último bloco precisa ter passado de `validBefore` + 60 s, e `authorizationState` é lido nesse bloco (emenda do ADR 0010). O relógio local só evita consultas antes da hora.
- Para a Unidade 6: o `fetch` pagador informa o resultado da compra (`confirmada`, `incerta`, `pendente`) só por `aoConcluirCompra`. O agente vai precisar desse estado como retorno tipado, junto do contrato único de erros já pedido nas notas da #34.
- O resumo da tarefa (#37) pode chamar `reconcileReservas` e mostrar o `ResumoDaConferencia`.
- `npm run conferir -- <tarefaId>` roda a conferência com a role de pagamento e imprime os saldos.
- A conferência antes de cada reserva roda dentro do gancho do x402. Uma falha dela só gera aviso, nunca bloqueia nem libera.

## Notas da #37

- O critério "a role de pagamento não tem permissão de IAM para escrever o teto" foi substituído pela emenda de 2026-12-14 (ADR 0012). O teste do fluxo prova que nenhuma operação do buyer escreve o teto e que só a criação da tarefa usa `Put`. O teste de infra prova que a role não tem `PutItem`.
- As consultas do `comprar-com-teto` são as mesmas de `seller/test/x402.test.ts`, conferidas por teste. Se o seller mudar a validação, o teste do buyer falha antes da execução real.
- O teste de consistência das consultas lê `seller/test/x402.test.ts` como texto. Se a forma desse arquivo mudar sem mudar o contrato, o teste do buyer quebra. A saída, quando incomodar, é mover as consultas válidas para `seller/src`.
