# seller

API da trilha Viagens que vende informação via x402 v2 na Base Sepolia, em Hono ([ADR 0005](../docs/adr/0005-servir-o-seller-com-hono-em-lambda.md)). Spec: [`specs/03-seller/spec.md`](../specs/03-seller/spec.md).

| Comando         | O que faz                                                           |
| --------------- | ------------------------------------------------------------------- |
| `npm ci`        | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run dev`   | Sobe o seller em `http://localhost:3000` (porta em `PORT`)          |
| `npm run check` | Formatação, lint, tipos e testes com cobertura mínima de 80%        |

## Configuração

| Variável          | Obrigatória | O que é                                                                                                                       |
| ----------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SELLER_PAY_TO`   | Sim         | Endereço que recebe os pagamentos ([ADR 0007](../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)). Não é segredo. |
| `FACILITATOR_URL` | Não         | Facilitador x402, `https` (padrão: `https://x402.org/facilitator`)                                                            |
| `PORT`            | Não         | Porta do servidor local, inteiro de 1 a 65535 (padrão: 3000). Ignorada na Lambda.                                             |

O seller se recusa a iniciar se a configuração for inválida. Rede, ativo e preços ficam no código.

```bash
SELLER_PAY_TO=0x1111111111111111111111111111111111111111 npm run dev
curl localhost:3000/saude
```

O mesmo app roda na Lambda pelo handler exportado em `src/lambda.ts`.
