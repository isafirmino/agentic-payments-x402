# 0008 — Custodiar a chave do buyer no KMS com assinatura só pela role de pagamento

Status: aceita

Data: 2026-12-13

## Contexto

O buyer assina pagamentos sozinho, sem uma pessoa aprovando cada compra. O enunciado prefere uma chave AWS KMS `ECC_SECG_P256K1` com `kms:Sign` restrito à role de pagamento e pede que outra custódia, se usada, explique quem pode assinar e como o acesso é auditado.

Os SDKs do x402 documentam só signer por chave privada em variável de ambiente. O AgentCore Payments usa carteiras da Coinbase ou da Stripe, não chave no KMS.

A key policy padrão do CDK dá `kms:*` à conta. Com ela, qualquer administrador poderia assinar. Apagar a chave tranca para sempre o USDC da carteira.

Nesta unidade o buyer ainda não existe na nuvem, e o seller só roda localmente.

## Decisão

- A chave do buyer fica no KMS e nunca sai de lá. Um signer próprio implementa a interface de signer do cliente x402 chamando `kms:Sign` sobre o digest EIP-712.
- A key policy não dá `kms:*` à conta. A conta fica só com administração e leitura da chave pública. A role de pagamento recebe `kms:Sign` e `kms:GetPublicKey`. Um `Deny` explícito bloqueia `kms:Sign` para qualquer principal que não seja a role.
- A chave é retida num `cdk destroy`, com janela de exclusão de 7 dias. A exclusão é um passo manual documentado.
- Enquanto o buyer não roda na nuvem, a role confia só no principal SSO da usuária, informado por contexto do CDK no deploy e nunca versionado. Sem esse contexto, a role não confia em nenhum humano.
- Antes de chamar o KMS, o signer só assina oferta com a rede, o ativo e o destinatário esperados e com valor dentro do maior preço do catálogo.
- A auditoria usa o Event history do CloudTrail, que registra `AssumeRole` e `Sign` com principal e horário por 90 dias.

## Alternativas consideradas

- **Chave privada em variável de ambiente ou no Secrets Manager:** é o caminho documentado pelo x402, mas a chave sai do cofre para a memória do processo e pode vazar por log ou dump; o requisito proíbe chave em variável de ambiente.
- **AgentCore Payments com carteira Coinbase ou Stripe:** tira a custódia da AWS e não atende ao "chave no KMS" preferido pelo enunciado.
- **Key policy padrão do CDK:** qualquer principal com `kms:Sign` por IAM na conta assinaria, o que quebra o "só a role de pagamento".
- **`DESTROY` no `cdk destroy`:** facilita a limpeza, mas um destroy por engano tranca o USDC da carteira.
- **Script local assinando com a credencial da usuária, sem role:** mais simples, mas o assinante deixaria de ser a role de pagamento.
- **Trail do CloudTrail com bucket S3:** retenção longa, mas com custo de armazenamento que os 90 dias grátis do Event history não exigem.

## Consequências

- Nenhum vazamento de arquivo, log ou prompt expõe a chave. Uma pessoa só assina assumindo a role, e isso fica registrado.
- O `Deny` bloqueia quem recebe `kms:Sign` por IAM, mas não quem administra a conta. Um administrador pode reescrever a key policy (`kms:PutKeyPolicy`) ou a trust policy da role (`iam:UpdateAssumeRolePolicy`) antes de assinar. A conta precisa manter `kms:PutKeyPolicy` para a chave continuar administrável. A defesa é a trilha: essas mudanças aparecem no CloudTrail, e a auditoria consulta `PutKeyPolicy` e `UpdateAssumeRolePolicy` além de `Sign` e `AssumeRole`.
- A confiança vale para a role do conjunto de permissões do SSO, compartilhada por todas as pessoas com esse conjunto na conta. Na conta do desafio, é só a usuária.
- A chave custa cerca de US$ 1 por mês enquanto existir; o custo entra na viabilidade econômica como custódia do buyer.
- Chave assimétrica não tem rotação automática: trocar a chave muda o endereço da carteira, e o USDC precisa ser transferido antes.
- O signer próprio precisa converter a assinatura DER, normalizar `s` e recuperar `v`. É código de segurança com teste dedicado.
- Quando o buyer virar Lambda, um ADR novo troca a confiança na usuária pela do serviço.
- Esquecer a limpeza manual mantém o custo; o README lista esse passo.
