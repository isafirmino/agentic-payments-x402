# buyer

Lado comprador do x402: signer que assina pelo AWS KMS, validação da oferta antes de assinar e cliente x402. Teto e reservas entram na Unidade 5. Spec: [`specs/04-carteira/spec.md`](../specs/04-carteira/spec.md). Custódia: [ADR 0008](../docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md).

| Comando            | O que faz                                                           |
| ------------------ | ------------------------------------------------------------------- |
| `npm ci`           | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run check`    | Formatação, lint, tipos e testes com cobertura mínima de 80%        |
| `npm run endereco` | Mostra o endereço da carteira, derivado da chave pública no KMS     |

## Configuração

| Variável        | Obrigatória | O que é                                                                                                                                                        |
| --------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SELLER_PAY_TO` | Sim         | Endereço que o seller deve anunciar no `402`, com checksum EIP-55 válido (ou todo em minúsculas). Oferta com outro destinatário não é assinada. Não é segredo. |
| `SELLER_URL`    | Não         | Origem do seller (padrão: `http://localhost:3000`). `https`, ou `http` só para `localhost`, sem caminho, credenciais, query ou fragmento.                      |

Região (`us-east-1`, [ADR 0009](../docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)), chave (`alias/agentic-payments-buyer`) e role (`AgenticPayments-Pagamento`) ficam no código, não em configuração. O ARN da role é montado em tempo de execução com a conta da credencial em uso, para nenhum número de conta ficar em variável de ambiente. Nenhuma chave privada passa pelo buyer: a assinatura é feita pelo KMS, assumindo a role de pagamento.

## Endereço da carteira

O endereço vem da chave pública da chave KMS (`GetPublicKey` pelo alias). O buyer confere que a chave é `ECC_SECG_P256K1` de assinatura e que a chave pública é um ponto válido da curva secp256k1 no formato SPKI, e devolve o endereço com checksum EIP-55. Resposta fora disso vira erro, nunca um endereço. A chave privada nunca sai do KMS.

Depois do deploy em [`infra/`](../infra/README.md), com o perfil SSO ativo (comando executado pela usuária, só de leitura):

```sh
npm run endereco
```

A saída traz o endereço, que vai receber o USDC de teste no faucet, e o identificador da chave por trás do alias, sem o número da conta. Falhas (sem deploy, sem credenciais, sessão expirada, sem permissão) aparecem como mensagem curta em português. Ler a chave pública é permitido à conta pela key policy; assinar, só à role de pagamento.

## Antes de assinar

Duas barreiras, nenhuma delas chega ao KMS quando recusa:

1. **Oferta** (`src/validate-oferta.ts`), ligada ao gancho `onBeforePaymentCreation` do cliente x402. Recusa a oferta escolhida se o esquema não for `exact`, a rede não for `eip155:84532`, o ativo não for o USDC da Base Sepolia, o `payTo` não for o `SELLER_PAY_TO`, o valor não for um inteiro de 1 a 30000 unidades (0,03 USDC, o maior preço do catálogo), o prazo passar de 300 s (o mesmo que o seller anuncia), o domínio EIP-712 não for o do USDC ou o método não for EIP-3009. Cada recusa lança `OfertaRecusadaError` com o motivo por campo e uma mensagem fixa, que nunca repete texto enviado pelo seller.
2. **Signer** (`src/signer.ts`). Só assina uma autorização `TransferWithAuthorization` (EIP-3009) do contrato USDC na rede 84532, saindo da própria carteira, para o `payTo` esperado, com valor de 1 a 30000 unidades e validade de no máximo 300 s (mais 60 s de folga de relógio). Ele lê cada campo uma única vez e calcula o hash de uma autorização montada por ele mesmo, nunca do objeto recebido: domínio customizado, `salt` ou campo que muda entre a conferência e o hash não passam. A primeira barreira confere a oferta anunciada; esta confere o que de fato vai ser assinado.

A assinatura usa `kms:Sign` sobre o hash EIP-712 (`MessageType: DIGEST`, `ECDSA_SHA_256`), pelo ARN da chave resolvido em `getEnderecoCarteira`. O DER do KMS vira `r` e `s`, com `s` sempre na metade baixa, e o `v` é o que recupera o endereço da carteira. Se nenhum recuperar, o signer falha em vez de devolver uma assinatura inválida.

Teto, saldo e reservas entram na Unidade 5.
