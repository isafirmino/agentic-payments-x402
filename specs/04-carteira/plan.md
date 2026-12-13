# Plano técnico — Carteira e custódia

Duas frentes:
- a chave e a role no CDK, em `infra/`;
- o pacote novo `buyer/` em TypeScript ([ADR 0003](../../docs/adr/0003-usar-typescript-e-python-por-pacote.md)), com a configuração de ferramentas copiada de `seller/`: `package.json` com `format:check`, `lint`, `typecheck`, `test` e `check`; `.npmrc`; ESLint; Prettier; `tsconfig`; Vitest com cobertura ≥ 80%.

Dependências previstas do `buyer`, todas em versão exata e respeitando o `min-release-age=7`:
- `@x402/fetch`, `@x402/core` e `@x402/evm` 2.33.0, a mesma versão do seller;
- `viem`, para hash EIP-712, recuperação de endereço e checksum;
- `@noble/curves`, para converter a assinatura DER do KMS em `r` e `s`; já vem com o `viem`;
- `@aws-sdk/client-kms` e `@aws-sdk/client-sts`;
- `zod`, para a configuração.

Fatos levantados no grilling, que respondem a #25:
- O cliente x402 aceita qualquer signer com `address` e `signTypedData` (`ClientEvmSigner`, em `@x402/evm`).
- `x402Client.onBeforePaymentCreation` pode abortar com um motivo antes de criar o pagamento: é ali que entra a validação da oferta.
- O cliente já tem um limite padrão de US$ 1 por pagamento, que fica ligado como segunda barreira.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #26 Chave KMS e role de pagamento | Em `infra/lib/agentic-payments-stack.ts`:<br>• chave `ECC_SECG_P256K1`/`SIGN_VERIFY`, alias, `RETAIN`, janela de 7 dias e tag do projeto;<br>• key policy explícita sem `kms:*` para a conta, com o `Deny` de `kms:Sign` condicionado a `aws:PrincipalArn`;<br>• role `AgenticPayments-Pagamento` com sessão de 1 hora, confiando no ARN do contexto `pagadorLocal` só quando ele existe;<br>• supressão de `AwsSolutions-KMS5` com justificativa;<br>• região `us-east-1` fixa em `infra/bin/app.ts`;<br>• saídas com o id da chave e o ARN da role;<br>• testes de template em `infra/test/`, reaproveitando `helpers.ts`;<br>• comandos de deploy no `infra/README.md`, executados pela usuária. |
| 2 | #106 Esqueleto do pacote `buyer/` | Configuração de ferramentas; `src/config.ts` com `loadConfig` (`SELLER_PAY_TO` com checksum e `SELLER_URL`) e as constantes `REGIAO`, `ALIAS_DA_CHAVE` e `NOME_DA_ROLE`; nenhum número de conta em configuração; `buyer` na matriz do `quality-node` em `.github/workflows/pr.yml` e em `.github/dependabot.yml`. Reaproveitar `seller/src/config.ts` (validação EIP-55) e a configuração de ferramentas do `seller/`. |
| 3 | #27 Derivar o endereço | `src/kms.ts` com `getEnderecoCarteira(kms)`: lê a chave pública SPKI em DER com `GetPublicKey` pelo alias, confere tipo, uso, prefixo e que o ponto está na curva, e devolve o endereço com checksum e o `KeyId` resolvido (ARN). Falhas do KMS viram mensagens em português. `src/scripts/show-endereco.ts` usa só as constantes (sem `loadConfig`) e imprime o endereço e o `KeyId` resolvido pelo alias. Testes com o vetor do gerador da curva e chaves geradas pelo `node:crypto`, sem conta viem local. |
| 4 | #28 Signer KMS | `src/validate-oferta.ts`: `validateOferta(requisitos, { payTo })` com as constantes da oferta (`REDE`, `ATIVO_USDC`, domínio EIP-712, `VALOR_MAXIMO_UNIDADES = 30000n`, prazo máximo) e recusa tipada por motivo; `createValidacaoAntesDeAssinar` lança `OfertaRecusadaError` no gancho `onBeforePaymentCreation`. Mensagens fixas, sem repetir texto do seller.<br>`src/signer.ts`: `createSignerKms({ kms, keyId, endereco, payTo })` implementa `ClientEvmSigner`. Lê cada campo uma vez, valida (tipo, domínio, origem, destinatário, valor, prazo, nonce) e calcula o hash de uma autorização EIP-3009 montada pelo próprio signer; `Sign` com `MessageType: DIGEST` pelo ARN resolvido na #27; DER para `r`/`s` com `s` baixo; `v` por recuperação. Recusa vira `AssinaturaRecusadaError` com o motivo; falha do KMS vira mensagem em português.<br>KMS simulado com `@noble/curves`; teste de consistência que lê `seller/src/ofertas.ts` como texto (ADR 0003); fluxo completo com `x402Client` e `ExactEvmScheme`. |
| 5 | #29 Abastecer a carteira | Manual, feito pela usuária depois de 1 e 3: o faucet da Circle no endereço impresso, conferido no Basescan. Registro na evidência. |
| 6 | #30 Primeira compra | `src/scripts/buy-agenda.ts`:<br>• monta o ARN da role com a conta de `GetCallerIdentity` e assume a role com `AssumeRole`;<br>• cria o `KMSClient` com essas credenciais;<br>• monta o `fetch` pagador por `src/cliente.ts` (`createClientePagador`, testado), que cria um `x402Client` novo por compra com `ExactEvmScheme`, o signer KMS e os ganchos numa ordem fixa (validação primeiro; na Unidade 5, a reserva por último), sem expor o cliente, e devolve a recusa tipada em vez do erro genérico do `@x402/fetch`;<br>• usa `wrapFetchWithPayment` com `redirect: 'error'`, para pagar `GET /agenda/cotacoes` no seller local sem seguir redirecionamento;<br>• imprime o `402`, o pagamento com a assinatura truncada, o `PAYMENT-RESPONSE` e o dado.<br>Evidência em `docs/evidencias/unidade-4.md`, com o hash e o link do Basescan. |
| 7 | #31 Custódia e auditoria | README seção 5: quem pode assinar, a key policy, a confiança temporária da usuária e a consulta ao Event history do CloudTrail (`Sign` e `AssumeRole`), com o evento real da compra; limpeza da chave no fim do desafio. |

Os ADRs 0008 (custódia da chave do buyer no KMS) e 0009 (região `us-east-1` e conta do Desafio 1) entram junto com esta spec.

Nos testes, o cliente KMS é injetado: nenhum teste chama a AWS nem a rede.

Scripts em `src/scripts/` são só cola (criam clientes, chamam e imprimem) e ficam fora da cobertura um a um, pelo nome. Toda lógica (ARN da role, truncamento da assinatura, formatação da saída) fica em módulos de `src/` com teste.

## Notas para a Unidade 5 (revisão da #30)

- Erro lançado num gancho `onBeforePaymentCreation` não passa por `onPaymentCreationFailure`. A reserva deve ser o último gancho antes de assinar, e todo gancho anterior a ela é embrulhado para capturar a falha.
- Confirmação e liberação da reserva vivem no embrulho do `fetch` pagador, não só nos ganchos: erro de rede depois de assinar, `402` de volta depois do pagamento e `200` sem `PAYMENT-RESPONSE` de sucesso só aparecem ali.
- Uma autorização EIP-3009 assinada pode ser liquidada até `validBefore`. Com resultado desconhecido, a reserva só é liberada depois do prazo (300 s + folga) ou depois de conferir `authorizationState` na cadeia.
