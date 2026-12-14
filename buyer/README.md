# buyer

Lado comprador do x402: signer que assina pelo AWS KMS, validação da oferta antes de assinar e cliente x402. Teto e reservas entram na Unidade 5. Spec: [`specs/04-carteira/spec.md`](../specs/04-carteira/spec.md). Custódia: [ADR 0008](../docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md).

| Comando            | O que faz                                                           |
| ------------------ | ------------------------------------------------------------------- |
| `npm ci`           | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run check`    | Formatação, lint, tipos e testes com cobertura mínima de 80%        |
| `npm run endereco` | Mostra o endereço da carteira, derivado da chave pública no KMS     |
| `npm run comprar`  | Faz a primeira compra: paga a agenda de hoje no seller (AWS real)   |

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

O preço esperado vem do próprio buyer: `src/precos.ts` (`ROTAS_PAGAS`) tem o caminho e o preço de cada rota (agenda 10000, bilheteria 30000 e mobilidade 20000 unidades), e o cliente pagador escolhe o preço pelo caminho da URL que ele mesmo vai chamar, nunca pelo que o seller anuncia. Uma rota fora da tabela, ou fora da origem do `SELLER_URL`, é recusada antes de qualquer requisição. Um teste confere a tabela contra o catálogo do seller.

Depois, duas barreiras, nenhuma delas chega ao KMS quando recusa:

1. **Oferta** (`src/validate-oferta.ts`), ligada ao gancho `onBeforePaymentCreation` do cliente x402. Recusa a oferta escolhida se o esquema não for `exact`, a rede não for `eip155:84532`, o ativo não for o USDC da Base Sepolia, o `payTo` não for o `SELLER_PAY_TO`, o valor não for exatamente o preço da rota, o prazo passar de 300 s (o mesmo que o seller anuncia), o domínio EIP-712 não for o do USDC ou o método não for EIP-3009. Cada recusa lança `OfertaRecusadaError` com o motivo por campo e uma mensagem fixa, que nunca repete texto enviado pelo seller.
2. **Signer** (`src/signer.ts`). Só assina uma autorização `TransferWithAuthorization` (EIP-3009) do contrato USDC na rede 84532, saindo da própria carteira, para o `payTo` esperado, com valor igual ao preço da rota e validade de no máximo 300 s (mais 60 s de folga de relógio). Ele lê cada campo uma única vez e calcula o hash de uma autorização montada por ele mesmo, nunca do objeto recebido: domínio customizado, `salt` ou campo que muda entre a conferência e o hash não passam. A primeira barreira confere a oferta anunciada; esta confere o que de fato vai ser assinado.

A assinatura usa `kms:Sign` sobre o hash EIP-712 (`MessageType: DIGEST`, `ECDSA_SHA_256`), pelo ARN da chave resolvido em `getEnderecoCarteira`. O DER do KMS vira `r` e `s`, com `s` sempre na metade baixa, e o `v` é o que recupera o endereço da carteira. Se nenhum recuperar, o signer falha em vez de devolver uma assinatura inválida.

## Orçamento da tarefa

Toda compra acontece dentro de uma tarefa, com teto em unidades inteiras de USDC ([ADR 0011](../docs/adr/0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md), [ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). O cliente pagador não existe sem tarefa (`orcamento: { dynamo, tarefaId }`).

1. **Reserva** (`src/reserva.ts`), o último gancho antes de assinar, depois da validação da oferta. Lê a tarefa e recusa sem transação quando ela não existe, está inconsistente, tem teto zero ou não tem saldo. Depois, numa transação, diminui `disponivel` só se ele cobrir o preço e cria a reserva `pendente`. Compras simultâneas nunca passam do teto: a condição é avaliada pelo DynamoDB. Uma transação cancelada por conflito com outra operação na mesma tarefa é repetida até 3 vezes; ela só vira `saldo_insuficiente` quando a releitura da tarefa mostra que falta saldo.
2. **Autorização gravada antes do `kms:Sign`**: o signer grava o `nonce` e o `validBefore` na reserva pendente. Se a gravação falhar, não assina. Toda assinatura tem o `nonce` guardado, para a conferência na blockchain (#36).
3. **Liberação na hora**: se a compra falha sem que o KMS tenha devolvido a assinatura (oferta recusada pelo signer, KMS negado, falha ao gravar o `nonce`), o valor volta ao `disponivel` e a reserva fica `liberada`. Liberar duas vezes não devolve em dobro. Se a liberação falhar, o cliente avisa por `aoFalharLiberacao` (o script imprime no terminal) e a reserva fica `pendente` até a conferência.
4. **Depois da assinatura**, a reserva fica `pendente`, prendendo o saldo, até a confirmação pela blockchain ([ADR 0010](../docs/adr/0010-confirmar-gastos-so-pela-blockchain.md), #36).

Erros da compra, um tipo por categoria:

| Erro                      | Quando                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OfertaRecusadaError`     | rota fora da tabela ou da origem do seller (`rota`), ou oferta fora do esperado                                                                                         |
| `OrcamentoRecusadoError`  | o orçamento recusa: `compras_desativadas`, `saldo_insuficiente`, `tarefa_inexistente` ou `tarefa_inconsistente`. O agente pode explicar ao viajante                     |
| `FalhaDoOrcamentoError`   | a tabela falhou, não o teto: `falha_de_acesso`, `conflito` com outra operação na mesma tarefa (depois de 3 tentativas) ou `reserva_nao_pendente`. Tentar de novo depois |
| `AssinaturaRecusadaError` | os dados tipados a assinar fora do esperado                                                                                                                             |
| `FalhaDaCarteiraError`    | falha do KMS ou assinatura que não recupera a carteira                                                                                                                  |

Nenhum deles chega ao `kms:Sign`, exceto a `FalhaDaCarteiraError` que vem do próprio KMS.

## Primeira compra

`npm run comprar` cria uma tarefa com o teto padrão de 0,05 USDC, paga `GET /agenda/cotacoes?data=<hoje em São Paulo>` (0,01 USDC) no seller dentro dela e imprime a evidência. Os passos, todos locais:

0. Com a sua credencial SSO, no papel de operadora, o script cria a tarefa na tabela `AgenticPayments-Orcamento`.

1. `GetCallerIdentity` descobre a conta da credencial em uso, só em memória, e monta o ARN da role `AgenticPayments-Pagamento`.
2. `AssumeRole` assume a role de pagamento por 15 minutos. Só ela pode assinar com a chave ([ADR 0008](../docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md)).
3. Com essas credenciais, o buyer lê o endereço da carteira e monta o `fetch` pagador (`src/cliente.ts`). A cada compra, ele cria um cliente x402 novo, com o signer KMS, o esquema `exact` em `eip155:84532`, a validação da oferta e a reserva no orçamento, sempre nessa ordem. O cliente não é exposto, então ninguém acrescenta ganchos fora dessa ordem.
4. O `fetch` pagador nunca segue redirecionamento (`redirect: 'error'`). Ao receber o `402`, valida a oferta, reserva o preço na tarefa, grava o `nonce`, assina pelo KMS e repete o pedido com `PAYMENT-SIGNATURE`.
5. O script imprime o `402` decodificado, o pagamento com a assinatura truncada, o `PAYMENT-RESPONSE` com o link do Basescan e o dado entregue. Conta e ARNs não aparecem. Tudo o que vem do seller é marcado como dado, não instrução, sai sem caracteres de controle de terminal e com tamanho limitado; o dado é lido com teto de 1 MiB.
6. A compra só conta como liquidada com HTTP 200 e um `PAYMENT-RESPONSE` de sucesso, recebido na resposta ao pedido pago, na Base Sepolia, com hash válido e pagador igual à carteira do buyer. O hash é declarado pelo seller: confira no Basescan.

Recusas chegam tipadas, como na tabela de [Orçamento da tarefa](#orçamento-da-tarefa). Falhas do STS viram mensagens curtas em português. Outros erros, como os do SDK do x402, que podem trazer texto do seller, aparecem só pelo nome. O próprio SDK do x402 também barra, antes do gancho, ativos fora da sua lista padrão.

Pré-requisitos, todos feitos pela usuária:

- deploy da chave e da tabela do orçamento em [`infra/`](../infra/README.md), com o contexto `pagadorLocal`;
- `npm run endereco` e USDC de teste na carteira do buyer, pelo faucet da Circle na Base Sepolia (#29);
- carteira do seller criada fora do projeto ([ADR 0007](../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)), da qual só o endereço é usado.

Em dois terminais, com o perfil SSO ativo:

```sh
cd seller && SELLER_PAY_TO=0x<endereço do seller> npm run dev
cd buyer && SELLER_PAY_TO=0x<endereço do seller> npm run comprar
```

A saída vai para [`docs/evidencias/unidade-4.md`](../docs/evidencias/unidade-4.md).
