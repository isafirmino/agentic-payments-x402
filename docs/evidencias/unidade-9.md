# Evidência da Unidade 9: aplicação na AWS com os serviços locais desligados

Issue: [#60](https://github.com/isafirmino/agentic-payments-x402/issues/60) · Unidade: [#56](https://github.com/isafirmino/agentic-payments-x402/issues/56) · Spec: [`specs/09-infra/spec.md`](../../specs/09-infra/spec.md)

_Execução real a preencher pela usuária. Os comandos AWS são rodados só por ela._

Seller, buyer, agente e API respondem pela AWS, sem nenhum deles rodando na máquina local. A tela é a única parte local.

**Não copie para cá:** e-mail, senha, token, endereço com `code=`, ids do user pool e do aplicativo, número de conta, ARN ou as URLs das funções. O id da tarefa e os hashes podem aparecer.

## Roteiro

1. **Publicar.** Siga [Publicar a aplicação](../../infra/README.md#publicar-a-aplicação), do passo 1 ao 4.
2. **Desligar o que é local.** Feche os terminais do seller, do buyer, do agente e da API. O comando não deve listar nada:

   ```sh
   ss -ltn | grep -E ':(3000|3001|3002)\b'
   ```

   A porta 8080 fica de fora porque outro programa da máquina pode usá-la; confira nela só que o agente não está ligado.

3. **Endereços.** Copie das saídas do deploy, só para o terminal:

   ```sh
   SELLER_URL=<SellerUrl, sem a barra do fim>
   BUYER_URL=<BuyerUrl, sem a barra do fim>
   API_URL=<ApiUrl, sem a barra do fim>
   ```

4. **Portas da frente.** Os esperados estão na tabela abaixo, na mesma ordem:

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' "$SELLER_URL/catalogo"
   curl -s -o /dev/null -w '%{http_code}\n' "$SELLER_URL/bilheteria/cotacoes?tipo=barco"
   curl -s -o /dev/null -w '%{http_code}\n' "$BUYER_URL/tarefas/00000000-0000-4000-8000-000000000000"
   curl -s -o /dev/null -w '%{http_code}\n' -X POST "$API_URL/tarefas"
   ```

5. **Conversa.** Entre pela tela, com `VITE_API_URL` igual à `ApiUrl` ([`frontend/README.md`](../../frontend/README.md)), ou pela CLI. Pergunte, antes das 14h de Brasília: "Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje."
6. **Assinatura.** No CloudTrail, o `Sign` da compra deve ter como origem a função do buyer, e não o seu login:

   ```sh
   aws cloudtrail lookup-events --region us-east-1 \
     --lookup-attributes AttributeKey=EventName,AttributeValue=Sign --max-results 5 \
     --query 'Events[].[EventTime,Username]' --output table
   ```

   O evento leva até 15 minutos para aparecer. Na Lambda, o `Username` é o nome da função.

7. **Fechar a role de pagamento.** Passo 6 de Publicar a aplicação. Depois, uma nova pergunta com compra precisa continuar funcionando, e o comando abaixo precisa dar `AccessDenied` com o seu login:

   ```sh
   aws sts assume-role --role-session-name teste --query AssumedRoleUser.AssumedRoleId \
     --role-arn "$(aws iam get-role --role-name AgenticPayments-Pagamento --query Role.Arn --output text)"
   ```

## Contexto

| Item                            | Valor         |
| ------------------------------- | ------------- |
| Data e hora (America/Sao_Paulo) | _a preencher_ |
| Commit publicado                | _a preencher_ |
| Tarefa                          | _a preencher_ |

## Verificações

| Verificação                                           | Esperado                                                     | Resultado                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `cdk diff` antes de publicar                          | Nenhuma troca ou remoção da chave, da tabela ou do user pool | _a preencher_                                                            |
| Portas 3000, 3001 e 3002 na máquina                   | Nada escutando                                               | OK: nada escutando                                                       |
| Catálogo do seller, sem login                         | `200`                                                        | OK: `200`                                                                |
| Bilheteria do seller, sem pagar                       | `402`                                                        | OK: `402`                                                                |
| Buyer, sem assinatura IAM                             | `403`                                                        | OK: `403`                                                                |
| API, sem login                                        | `401`                                                        | OK: `401`                                                                |
| Pergunta respondida, com as compras no resumo         | Gasto dentro do teto                                         | OK: gasto de 0,05 com teto de 0,05 ([Unidade 8](unidade-8.md#conversas)) |
| `Sign` no CloudTrail                                  | `Username` é `AgenticPayments-Buyer`                         | OK: os cinco mais recentes são de `AgenticPayments-Buyer`                |
| `assume-role` na role de pagamento, depois do passo 7 | `AccessDenied`                                               | OK: `AccessDenied`                                                       |
| Nova compra depois do passo 7                         | Confirmada                                                   | _a preencher_                                                            |

## Assinaturas no CloudTrail

| `Sign` (America/Sao_Paulo) | `Username`              | Compra na [Unidade 8](unidade-8.md#transações-no-basescan) |
| -------------------------- | ----------------------- | ---------------------------------------------------------- |
| 19:50:05                   | `AgenticPayments-Buyer` | Teto de 0,03: bilheteria                                   |
| 19:52:17 e 19:52:18        | `AgenticPayments-Buyer` | Teto de 0,10: bilheteria e agenda                          |
| 20:19:12 e 20:19:44        | `AgenticPayments-Buyer` | Compra útil: bilheteria e mobilidade                       |

A compra é associada pelo horário da conversa; o CloudTrail não mostra a tarefa.

## Transações no Basescan

| Compra                | Transação                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Bilheteria, 0,03 USDC | [`0x7526791b…b0b7`](https://sepolia.basescan.org/tx/0x7526791b7822ece511a3491688573b4cab2e403a34287d751707b6ef5f13b0b7) |
| Mobilidade, 0,02 USDC | [`0x8cd8d593…8255`](https://sepolia.basescan.org/tx/0x8cd8d593f9bb5a22f9b809186cb7020a10a51851c1cf99430f31c9d60f478255) |
