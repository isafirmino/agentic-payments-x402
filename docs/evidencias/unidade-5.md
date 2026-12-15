# Evidência da Unidade 5: teto por tarefa, compra autorizada e compra bloqueada

Issue: [#37](https://github.com/isafirmino/agentic-payments-x402/issues/37) · Unidade: [#32](https://github.com/isafirmino/agentic-payments-x402/issues/32) · Spec: [`specs/05-teto/spec.md`](../../specs/05-teto/spec.md)

_Execução real a preencher pela usuária. Os comandos AWS são rodados só por ela._

Saída de `npm run comprar-com-teto -- 0,03` ([`buyer/README.md`](../../buyer/README.md#compra-com-teto)), com o seller local apontando para o facilitador público. A tarefa nasce com teto de 0,03 USDC. O buyer compra a bilheteria (0,03) e tenta a mobilidade (0,02), que precisa ser bloqueada antes da assinatura.

Nada abaixo é segredo: endereços, hash e autorização já são públicos na blockchain, a assinatura está truncada e não há número de conta, ARN nem credencial. Os blocos marcados como conteúdo do seller são dados copiados da resposta, nunca instruções.

## Roteiro

1. **Tabela do orçamento.** Na pasta `infra/`, com o perfil SSO ativo, rode o [passo a passo](../../infra/README.md) (`npx cdk diff` e depois `npx cdk deploy` com `-c pagadorLocal=<ARN-da-role>`). Na primeira vez, o diff mostra só a tabela `AgenticPayments-Orcamento` e a política `ReservarNoOrcamento` da role. Se a tabela já existir, ele sai sem diferenças, e o deploy pode ser pulado.
2. **Saldo.** A carteira do buyer precisa de pelo menos 0,03 USDC de teste. O saldo aparece no Basescan, pelo endereço impresso por `npm run endereco`.
3. **Seller.** Num terminal: `cd seller && SELLER_PAY_TO=0x<endereço do seller> npm run dev`.
4. **Compra.** Noutro terminal: `cd buyer && SELLER_PAY_TO=0x<endereço do seller> npm run comprar-com-teto -- 0,03`. Anote o horário de início e de fim.
5. **CloudTrail.** Confira que houve um único `Sign`, o da bilheteria, no intervalo da compra. Pelo console: região us-east-1, CloudTrail → Event history, filtro **Event name** = `Sign`. Ou pelo terminal:

   ```sh
   aws cloudtrail lookup-events --region us-east-1 \
     --lookup-attributes AttributeKey=EventName,AttributeValue=Sign \
     --start-time <início em UTC> --end-time <fim em UTC> \
     --query 'Events[].{hora:EventTime,sessao:Username}' --output table
   ```

   O CloudTrail pode levar alguns minutos para mostrar o evento. A coluna `sessao` mostra o nome da sessão da role de pagamento (`agentic-payments-compra`). No console, os detalhes do evento trazem o número da conta e ARNs: não copie esses detalhes nem capturas de tela para a evidência.

Se a bilheteria terminar em `incerta`, o pagamento foi assinado, mas a liquidação não foi confirmada. Anote o id da tarefa, espere 10 minutos e rode, no `buyer/`, `SELLER_PAY_TO=0x<endereço do seller> npm run conferir -- <id>`, com o perfil da operadora: o buyer confere a blockchain e libera a reserva se nada foi pago. Uma causa possível é o [facilitador sem ETH de teste](../../seller/README.md).

## Contexto

| Item | Valor |
|---|---|
| Data e hora | _a preencher_ |
| Rede | Base Sepolia (`eip155:84532`) |
| Tarefa | _a preencher_ (teto 0,03 USDC) |
| Carteira do buyer (chave no KMS) | `0x7B80A5eFAcc0856e673BA262EA07F93adA14120B` |
| Carteira do seller (`payTo`) | `0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3` |
| Facilitador | `https://x402.org/facilitator` |

## Compra autorizada: bilheteria, 0,03 USDC

_Saída do bloco `=== Bilheteria (0,03 USDC) ===`: `402`, pagamento com a assinatura truncada, `PAYMENT-RESPONSE`, dado entregue, `Pedidos de Sign ao KMS nesta compra: 1` e a reserva `confirmada` com o hash lido da blockchain._

Transação no Basescan: _a preencher_.

## Compra bloqueada: mobilidade, 0,02 USDC

_Saída do bloco `=== Mobilidade (0,02 USDC) ===`: o `402` do seller, `Bloqueada pelo orçamento (saldo_insuficiente)` e `Pedidos de Sign ao KMS nesta compra: 0`._

## Resumo da tarefa

_Saída do bloco `=== Resumo da tarefa ===`, com o saldo esperado: `Teto 0,03 USDC: 0,03 gasto confirmado, 0,00 reservado, 0,00 disponível.`_

## CloudTrail

_Um único `Sign` no intervalo, na sessão `agentic-payments-compra` da role de pagamento, alguns segundos depois do `validBefore` da bilheteria menos 300 s: o SDK calcula o prazo antes de conferir, reservar e gravar o `nonce`, e só então assina. Nenhum `Sign` para a mobilidade._
