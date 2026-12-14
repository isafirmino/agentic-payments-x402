# 0010 — Confirmar gastos só pela blockchain

Status: aceita

Data: 2026-12-14

## Contexto

O teto exige saber quanto já foi gasto em cada tarefa. O valor é reservado antes da assinatura, mas o destino da reserva depende do resultado do pagamento, e esse resultado chega pelo seller, que não é confiável:

- uma autorização EIP-3009 assinada pode ser liquidada por qualquer pessoa até o `validBefore`, inclusive pelo seller depois de responder erro;
- o seller pode declarar sucesso, com um hash qualquer, sem ter liquidado;
- erro de rede, `402` depois do pagamento ou resposta sem `PAYMENT-RESPONSE` deixam o resultado desconhecido.

Liberar a reserva em qualquer falha pode estourar o teto. Confirmar com base no seller pode registrar gasto que não houve. O contrato USDC registra, por `authorizationState(carteira, nonce)`, se cada autorização foi usada, e emite `AuthorizationUsed(carteira, nonce)` com os dois campos indexados.

## Decisão

Só a blockchain confirma um gasto. Falha antes da assinatura libera a reserva na hora. Depois da assinatura:

- com sucesso declarado, o buyer consulta `authorizationState` na hora: verdadeiro confirma; falso deixa a reserva incerta;
- sem sucesso declarado, a reserva fica incerta;
- uma reserva incerta é conferida depois de `validBefore` + 60 s, antes de cada nova reserva da tarefa, no resumo e por comando manual: usada vira gasto confirmado; não usada é liberada; falha na consulta mantém incerta.

O hash de um gasto confirmado vem do log `AuthorizationUsed` da blockchain, nunca do seller. A consulta usa o RPC público da Base Sepolia, trocável por `BASE_SEPOLIA_RPC_URL`.

## Alternativas consideradas

- **Liberar a reserva em qualquer falha:** simples, mas uma autorização liquidada depois da falha fura o teto.
- **Manter toda reserva incerta presa para sempre:** nunca fura o teto, mas desperdiça saldo em toda falha sem liquidação.
- **Confiar no sucesso declarado pelo seller:** nunca fura o teto, mas registra gastos falsos e um hash que pode não existir.
- **Job agendado de conferência:** exige infra na nuvem que só chega na Unidade 9; a conferência sob demanda roda quando o saldo importa.
- **RPC de provedor com chave de API:** mais estável, mas cria um segredo novo para um volume de poucas leituras por tarefa.

## Consequências

- O teto nunca é ultrapassado e todo gasto registrado tem prova e hash na blockchain.
- Uma reserva incerta prende saldo por até cerca de 6 minutos (prazo de 300 s mais 60 s de folga).
- O buyer passa a depender de um RPC da Base Sepolia. Se ele cair, as reservas ficam incertas e nada é liberado indevidamente.
- Cada compra faz duas ou três leituras na blockchain, sem custo de gás, cerca de 1 s a mais.
- Na Base Mainnet vale o mesmo; o custo entra na viabilidade como zero, com essa hipótese.
- Se o prazo da autorização mudar, o tempo máximo de saldo preso muda junto.
