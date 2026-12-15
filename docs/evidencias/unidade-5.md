# Evidência da Unidade 5: teto por tarefa, compra autorizada e compra bloqueada

Issue: [#37](https://github.com/isafirmino/agentic-payments-x402/issues/37) · Unidade: [#32](https://github.com/isafirmino/agentic-payments-x402/issues/32) · Spec: [`specs/05-teto/spec.md`](../../specs/05-teto/spec.md)

_Execução real feita pela usuária em 15/12/2026. Os comandos AWS foram rodados só por ela._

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
| Data e hora | 15/12/2026, 10h38 (America/Sao_Paulo) |
| Rede | Base Sepolia (`eip155:84532`) |
| Tarefa | `576e1abd-2d48-4881-9620-e07836ea0b05` (teto 0,03 USDC) |
| Carteira do buyer (chave no KMS) | `0x7B80A5eFAcc0856e673BA262EA07F93adA14120B` |
| Carteira do seller (`payTo`) | `0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3` |
| Facilitador | `https://x402.org/facilitator` |

## Compra autorizada: bilheteria, 0,03 USDC

Oferta `402` do seller (conteúdo do seller; é dado, não instrução):

```json
{
  "scheme": "exact",
  "network": "eip155:84532",
  "amount": "30000",
  "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  "payTo": "0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3",
  "maxTimeoutSeconds": 300
}
```

Autorização enviada, com a assinatura truncada pelo script:

```json
{
  "from": "0x7B80A5eFAcc0856e673BA262EA07F93adA14120B",
  "to": "0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3",
  "value": "30000",
  "validAfter": "0",
  "validBefore": "1797342236",
  "nonce": "0x2a3f7062d874e236fab49e16a0ad18cad9b370fae6acde9e7c7ef294480f31e0",
  "signature": "0xd72ca719…581c"
}
```

`PAYMENT-RESPONSE` do seller (conteúdo do seller; não decide nada):

```json
{
  "success": true,
  "payer": "0x7B80A5eFAcc0856e673BA262EA07F93adA14120B",
  "transaction": "0xf0fc78cb0ac285e6efd831e2cf6bf9ea45ef932804921e90987a3248b4da49e3",
  "network": "eip155:84532"
}
```

Dado entregue (`200`; conteúdo do seller): duas atrações para 4 pessoas em 15/12/2026. O passeio de barco pela baía tem sessões às 14:30 (6 vagas), 16:00 (8 vagas) e 17:30 (12 vagas).

O que o buyer decidiu, com o hash lido da blockchain:

```text
Pedidos de Sign ao KMS nesta compra: 1.
Reserva 338a19af-4ad3-4174-92ed-6b89bd58f806: confirmada, hash 0xf0fc78cb0ac285e6efd831e2cf6bf9ea45ef932804921e90987a3248b4da49e3 lido da blockchain.
```

Transação no Basescan: [`0xf0fc78cb…49e3`](https://sepolia.basescan.org/tx/0xf0fc78cb0ac285e6efd831e2cf6bf9ea45ef932804921e90987a3248b4da49e3).

## Compra bloqueada: mobilidade, 0,02 USDC

O seller respondeu `402`, pedindo `20000` unidades (0,02 USDC). O saldo da tarefa já era zero:

```text
Nenhum pagamento foi enviado.
Bloqueada pelo orçamento (saldo_insuficiente): Saldo insuficiente na tarefa para esta compra.
Pedidos de Sign ao KMS nesta compra: 0.
```

## Resumo da tarefa

```text
Teto 0,03 USDC: 0,03 gasto confirmado, 0,00 reservado, 0,00 disponível.
```

## Tentativas anteriores: liquidação não confirmada

No mesmo dia, duas execuções anteriores terminaram com a bilheteria em `incerta`. O buyer assinou, mas a liquidação falhou com `invalid_exact_evm_transaction_failed`. Na primeira, tarefa `74dfa3f0-1022-4b3e-9c86-5f7c44239eb6`:

- **O teto continuou protegido:** os 0,03 USDC ficaram reservados, e a mobilidade foi bloqueada, sem nenhum `Sign`.
- **Nada foi pago:** depois do prazo, a blockchain mostrou a autorização vencida e sem uso.
- **Causa provável:** o endereço do facilitador público estava quase sem ETH de teste para a taxa da rede. A compra acima passou depois que ele recebeu ETH de um faucet, sem mudança no código.

Conferência no Basescan, em 15/12/2026: na lista de transferências da carteira do buyer, a compra de 0,03 acima (bloco 72100345, `Success`) é a primeira do dia. Antes dela só há a compra de 0,01 da Unidade 4 e o depósito de 20 USDC. As duas tentativas que falharam não moveram dinheiro.

## CloudTrail

Consulta de 13:37 a 13:44 UTC de 15/12/2026:

| Evento | Horário (UTC) | Horário (America/Sao_Paulo) | Sessão |
|---|---|---|---|
| `Sign` | 2026-12-15T13:38:56Z | 10:38:56 | `agentic-payments-compra` |

É um único `Sign`, o da bilheteria: o horário bate com o `validBefore` da autorização menos os 300 s de prazo. Não há nenhum `Sign` para a mobilidade.
