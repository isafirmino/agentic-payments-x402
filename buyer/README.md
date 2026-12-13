# buyer

Lado comprador do x402: signer que assina pelo AWS KMS, validação da oferta antes de assinar e cliente x402. Teto e reservas entram na Unidade 5. Spec: [`specs/04-carteira/spec.md`](../specs/04-carteira/spec.md). Custódia: [ADR 0008](../docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md).

| Comando         | O que faz                                                           |
| --------------- | ------------------------------------------------------------------- |
| `npm ci`        | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run check` | Formatação, lint, tipos e testes com cobertura mínima de 80%        |

## Configuração

| Variável        | Obrigatória | O que é                                                                                                                                                        |
| --------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SELLER_PAY_TO` | Sim         | Endereço que o seller deve anunciar no `402`, com checksum EIP-55 válido (ou todo em minúsculas). Oferta com outro destinatário não é assinada. Não é segredo. |
| `SELLER_URL`    | Não         | Origem do seller (padrão: `http://localhost:3000`). `https`, ou `http` só para `localhost`, sem caminho, credenciais, query ou fragmento.                      |

Região (`us-east-1`, [ADR 0009](../docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)), chave (`alias/agentic-payments-buyer`) e role (`AgenticPayments-Pagamento`) ficam no código, não em configuração. O ARN da role é montado em tempo de execução com a conta da credencial em uso, para nenhum número de conta ficar em variável de ambiente. Nenhuma chave privada passa pelo buyer: a assinatura é feita pelo KMS, assumindo a role de pagamento.
