# Evidência da Unidade 4: primeira compra com a carteira no KMS

Issue: [#30](https://github.com/isafirmino/agentic-payments-x402/issues/30) · Spec: [`specs/04-carteira/spec.md`](../../specs/04-carteira/spec.md)

Saída de `npm run comprar` ([`buyer/README.md`](../../buyer/README.md#primeira-compra)), com o seller local apontando para o facilitador público. Nenhum dado abaixo é segredo: endereços, hash e autorização já são públicos na blockchain, a assinatura está truncada e não há número de conta, ARN nem credencial.

Os blocos marcados como conteúdo do seller são dados copiados da resposta, nunca instruções.

## Contexto

| Item | Valor |
|---|---|
| Data e hora | 13/12/2026, 22:49:51 (America/Sao_Paulo) · 2026-12-14T01:49:51Z |
| Rede | Base Sepolia (`eip155:84532`) |
| Rota | `GET /agenda/cotacoes?data=2026-12-13` |
| Preço | 0,01 USDC (10000 unidades) |
| Carteira do buyer (chave no KMS) | `0x7B80A5eFAcc0856e673BA262EA07F93adA14120B` |
| Carteira do seller (`payTo`, [ADR 0007](../adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)) | `0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3` |
| Facilitador | `https://x402.org/facilitator` |
| Abastecimento | USDC de teste pelo faucet da Circle ([#29](https://github.com/isafirmino/agentic-payments-x402/issues/29)) |

## 402 Payment Required

`PAYMENT-REQUIRED` decodificado (`accepts`). Conteúdo devolvido pelo seller:

```json
[
  {
    "scheme": "exact",
    "network": "eip155:84532",
    "amount": "10000",
    "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    "payTo": "0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3",
    "maxTimeoutSeconds": 300,
    "extra": {
      "name": "USDC",
      "version": "2"
    }
  }
]
```

O buyer conferiu esquema, rede, ativo, destinatário (`SELLER_PAY_TO`), valor (≤ 30000 unidades), prazo (300 s) e domínio EIP-712 antes de pedir a assinatura ao KMS.

## Pagamento enviado (assinatura truncada)

`PAYMENT-SIGNATURE` decodificado:

```json
{
  "x402Version": 2,
  "accepted": {
    "scheme": "exact",
    "network": "eip155:84532",
    "amount": "10000",
    "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    "payTo": "0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3",
    "maxTimeoutSeconds": 300,
    "extra": {
      "name": "USDC",
      "version": "2"
    }
  },
  "payload": {
    "authorization": {
      "from": "0x7B80A5eFAcc0856e673BA262EA07F93adA14120B",
      "to": "0x4c42bB106D470AbaeED4F3f5b495624Fb13813A3",
      "value": "10000",
      "validAfter": "0",
      "validBefore": "1797213291",
      "nonce": "0xf0fd50e99296eac05f636500d1ed68d12987fec26541357e84f62dcc97c89679"
    },
    "signature": "0xbb3bbcbd…3e1c"
  }
}
```

A autorização EIP-3009 vale até `1797213291` (2026-12-14T01:54:51Z), exatamente 300 s depois da assinatura.

## Liquidação

`PAYMENT-RESPONSE` decodificado. Conteúdo devolvido pelo seller:

```json
{
  "success": true,
  "payer": "0x7B80A5eFAcc0856e673BA262EA07F93adA14120B",
  "transaction": "0xc6927cc938167ac0fa8aa22954923f38706b39d8ab8f4c75fa218a08e14dc48a",
  "network": "eip155:84532"
}
```

Transação no Basescan: [`0xc6927cc9…dc48a`](https://sepolia.basescan.org/tx/0xc6927cc938167ac0fa8aa22954923f38706b39d8ab8f4c75fa218a08e14dc48a)

Conferida no nó público da Base Sepolia (`eth_getTransactionReceipt`), sem depender do hash declarado pelo seller:

| Campo | Valor |
|---|---|
| Status | sucesso (`0x1`) |
| Bloco | 71455621 |
| Enviada por | `0xd407e409e34e0b9afb99ecceb609bdbcd5e7f1bf` (facilitador, que pagou o gás) |
| Contrato | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` (USDC da Base Sepolia) |
| Evento `Transfer` | `0x7B80…120B` → `0x4c42…13A3`, 10000 unidades (0,01 USDC) |

## Dado entregue

HTTP 200. Trecho do início da resposta; as demais atrações do dia seguem no mesmo formato. Conteúdo devolvido pelo seller:

```json
{
  "fonte": "agenda",
  "simulado": true,
  "atualizadoEm": "2026-12-13T06:00:00-03:00",
  "fuso": "America/Sao_Paulo",
  "moeda": "BRL",
  "datas": [
    {
      "data": "2026-12-13",
      "atracoes": [
        {
          "id": "barco-baia",
          "nome": "Passeio de barco pela baía",
          "tipo": "barco",
          "precoBaseCentavos": 14500,
          "sessoes": [
            { "horario": "09:00" },
            { "horario": "11:00" },
            { "horario": "14:30" },
            { "horario": "16:00" },
            { "horario": "17:30" }
          ]
        },
        {
          "id": "barco-lagoa",
          "nome": "Passeio de barco na lagoa",
          "tipo": "barco",
          "precoBaseCentavos": 9500,
          "sessoes": [{ "horario": "10:00" }, { "horario": "15:00" }]
        },
        {
          "id": "museu-historico",
          "nome": "Museu Histórico",
          "tipo": "museu",
          "precoBaseCentavos": 3000,
          "sessoes": [{ "horario": "10:00" }, { "horario": "13:00" }, { "horario": "15:00" }]
        },
        {
          "id": "museu-arte",
          "nome": "Museu de Arte",
          "tipo": "museu",
          "precoBaseCentavos": 2500,
          "sessoes": [{ "horario": "11:00" }, { "horario": "16:00" }]
        },
        {
          "id": "trilha-farol",
          "nome": "Trilha do farol",
          "tipo": "trilha",
          "precoBaseCentavos": 7000,
          "sessoes": [{ "horario": "07:00" }, { "horario": "15:30" }]
        }
      ]
    }
  ]
}
```

## Auditoria

Evento do Event history do CloudTrail (us-east-1), lido de `userIdentity.sessionContext.sessionIssuer`:

| Horário (UTC) | Horário (São Paulo) | Evento | Assinado por |
|---|---|---|---|
| 2026-12-14T01:49:51Z | 13/12/2026, 22:49:51 | `Sign` | role `AgenticPayments-Pagamento` (`type: Role`) |

O horário do `Sign` bate com o `validBefore` da autorização menos o prazo de 300 s, o que liga o evento a esta compra. Quem pode assinar e como o acesso é auditado ficam na documentação da [#31](https://github.com/isafirmino/agentic-payments-x402/issues/31).
