# 04 — Carteira e custódia

Issue: #24

## Problema

O buyer precisa pagar sozinho, sem uma pessoa aprovando cada compra. Para isso, alguém tem de assinar os pagamentos, e quem guarda a chave decide quanto dinheiro pode sair. Uma chave em variável de ambiente, arquivo ou prompt pode vazar por log, commit ou injeção no chat. Sem uma custódia que só deixe a role de pagamento assinar, e sem registro de quem assinou, não há como confiar no buyer nem provar ao avaliador que a compra foi autorizada.

## Solução

A carteira do buyer é uma chave no AWS KMS que nunca sai de lá. Só a role de pagamento pode usá-la para assinar, e cada assinatura fica registrada no CloudTrail. O endereço da carteira vem da chave pública, e a carteira é abastecida com USDC de teste.

Um cliente simples, rodando localmente com a role de pagamento, faz a primeira compra real no seller da Unidade 3. Antes de chegar ao KMS, ele confere que a oferta é da rede, do ativo e do destinatário esperados e que o valor não passa do maior preço do catálogo. A compra fica registrada com o `402`, o hash da transação, o dado entregue e o evento de assinatura.

## Histórias

1. Como buyer, eu quero assinar pagamentos com uma chave que nunca sai do KMS, para que nenhum vazamento de arquivo, log ou prompt exponha a carteira.
2. Como operadora, eu quero que só a role de pagamento possa assinar com a chave, mesmo que alguém receba `kms:Sign` por IAM, e que qualquer mudança nas políticas fique registrada, para que ninguém mais movimente a carteira sem deixar rastro.
3. Como operadora, eu quero saber o endereço da carteira a partir da chave pública, para abastecê-la no faucet sem nunca ver a chave privada.
4. Como buyer, eu quero recusar uma oferta com rede, ativo ou destinatário diferentes do esperado, antes de chegar ao KMS, para não pagar a quem não devo.
5. Como buyer, eu quero recusar uma oferta com valor acima do maior preço do catálogo, antes de chegar ao KMS, para que um seller adulterado não drene a carteira.
6. Como operadora, eu quero rodar a primeira compra pelo meu computador assumindo a role de pagamento, para provar o caminho completo antes do buyer existir na nuvem.
7. Como avaliadora, eu quero ver o `402`, o hash da transação, o dado entregue e o evento de assinatura no CloudTrail, para conferir que a compra foi real e assinada pela role de pagamento.
8. Como operadora, eu quero que um `cdk destroy` não apague a chave, para não trancar por engano o USDC da carteira.
9. Como avaliadora, eu quero ler quem pode assinar e como o acesso é auditado, para avaliar a custódia sem acesso à conta.

## Critérios de aceite

- [ ] Chave KMS `ECC_SECG_P256K1` com uso `SIGN_VERIFY`, criada pelo CDK em `us-east-1`, com alias `alias/agentic-payments-buyer` e tag `projeto=agentic-payments-x402`.
- [ ] A key policy não dá `kms:*` à conta. `kms:Sign` é permitido só à role `AgenticPayments-Pagamento`, e um `Deny` explícito o bloqueia para qualquer outro principal.
- [ ] A chave fica retida num `cdk destroy` e tem janela de exclusão de 7 dias.
- [ ] A role de pagamento só confia num principal humano quando o deploy recebe esse ARN por contexto do CDK; o ARN nunca entra no Git.
- [ ] O endereço da carteira é derivado da chave pública, com checksum EIP-55.
- [ ] O signer assina o pagamento x402 via KMS, e a assinatura é válida para o endereço derivado (`s` normalizado, `v` recuperado).
- [ ] O signer recusa, antes de chamar o KMS, oferta com rede diferente de `eip155:84532`, ativo diferente do USDC da Base Sepolia, `payTo` diferente de `SELLER_PAY_TO` ou valor acima de 30000 unidades (0,03 USDC).
- [ ] Nenhuma chave privada, frase de recuperação, ARN de conta ou credencial em variáveis de ambiente, arquivos, Git, prompts ou logs.
- [x] Carteira abastecida com USDC de teste pelo faucet da Circle.
- [x] Primeira compra real (agenda, 0,01 USDC) registrada com o `402` decodificado, o pagamento com a assinatura truncada, o hash da transação com link para o Basescan, o dado entregue e o evento `Sign` do CloudTrail feito pela role.
- [ ] Documentação de quem pode assinar e de como o acesso é auditado (Event history do CloudTrail).
- [ ] Pacote `buyer` na matriz do `quality` e no Dependabot, com cobertura ≥ 80%.

## Decisões de implementação

- **Conta e região:** a mesma conta e o mesmo perfil SSO do Desafio 1, em `us-east-1`, com o bootstrap do CDK já feito. A região fica fixa no app do CDK, sem depender de variável de ambiente.
- **Comandos AWS:** só a usuária executa (`cdk deploy`, `aws sts`, `aws kms`, o script da compra). O agente prepara cada comando e explica o que ele faz. As credenciais são temporárias, via SSO; nunca há chave de acesso em arquivo.
- **Chave:** `ECC_SECG_P256K1`, `SIGN_VERIFY`, sem rotação automática, porque chave assimétrica não suporta. Trocar a chave muda o endereço da carteira. A regra `AwsSolutions-KMS5` do cdk-nag é suprimida só nessa chave, com essa justificativa.
- **Key policy:**
  - a conta (root) só administra a chave (descrever, habilitar, desabilitar, tags, agendar e cancelar exclusão) e lê a chave pública;
  - a role de pagamento recebe `kms:Sign` e `kms:GetPublicKey`;
  - um `Deny` de `kms:Sign` vale para todo principal cujo ARN não seja o da role.
  O `Deny` garante o critério mesmo que alguém receba `kms:Sign` ou `kms:*` por IAM. Quem administra a conta ainda pode reescrever a key policy ou a trust policy antes de assinar; isso fica no CloudTrail (`PutKeyPolicy`, `UpdateAssumeRolePolicy`), e a auditoria consulta esses eventos.
- **Ciclo de vida:** a chave é retida num `cdk destroy`, com janela de exclusão de 7 dias. A exclusão é um passo manual no README, junto com o CDKToolkit. Custo de cerca de US$ 1 por mês, citado na viabilidade econômica.
- **Role de pagamento** (`AgenticPayments-Pagamento`):
  - nesta unidade, confia só na role do conjunto de permissões SSO da usuária, recebida por contexto do CDK (com `*` só no lugar do sufixo); sem o contexto, não confia em nenhum humano;
  - a sessão dura no máximo 1 hora;
  - quando o buyer virar Lambda, um ADR novo troca a confiança humana pela do serviço.
- **Pacote `buyer/`** (TypeScript, [ADR 0003](../../docs/adr/0003-usar-typescript-e-python-por-pacote.md)): esqueleto no padrão do `seller`, com signer KMS, derivação do endereço e o script da primeira compra. As dependências do x402 ficam na mesma versão do seller (2.33), por causa do `min-release-age=7`.
- **Signer:** expõe o endereço e a assinatura de dados tipados (EIP-712), que é o que o cliente x402 exige.
  - A assinatura usa `kms:Sign` sobre o digest de 32 bytes com `ECDSA_SHA_256`.
  - O signer converte o DER em `r` e `s`, normaliza `s` para a metade baixa e escolhe o `v` que recupera o endereço da carteira.
  - O pagamento é uma autorização EIP-3009, e quem paga o gás é o facilitador: a carteira só precisa de USDC.
- **Validação antes de assinar:** um gancho do cliente x402 roda antes da criação do pagamento e aborta se:
  - a rede não for `eip155:84532`;
  - o ativo não for o USDC da Base Sepolia;
  - o `payTo` não for o `SELLER_PAY_TO`;
  - o valor passar de 30000 unidades.
  Rede, ativo e valor máximo são constantes do `buyer`, e o `payTo` vem de configuração. Na Unidade 5, essa validação ganha teto e reserva.
- **Prazo da autorização (decidido na #28):** o buyer só aceita `maxTimeoutSeconds` de 1 a 300 s, o mesmo valor que o seller anuncia explicitamente, e o signer recusa autorização com `validBefore` além de agora + 300 s + 60 s de folga de relógio. Um teste de consistência compara os dois lados. Motivo: o prazo é o tempo em que uma assinatura ainda pode ser liquidada; sem teto, um seller adulterado poderia pedir uma autorização válida por meses. Na Unidade 5 ele também limita quanto tempo uma reserva com resultado desconhecido fica presa antes de poder ser liberada.
- **Segunda barreira no signer (#28):** além do gancho, o signer confere os dados tipados (EIP-3009, domínio do USDC, origem na carteira, destino no `payTo`, valor e prazo) e assina o hash de uma autorização que ele mesmo monta, nunca o objeto recebido. Mensagens de recusa são fixas e não repetem texto do seller.
- **Primeira compra:** um script local:
  1. assume a role de pagamento via STS;
  2. paga `GET /agenda/cotacoes` no seller local, que aponta para o facilitador público;
  3. imprime o `402`, o pagamento sem a assinatura inteira, o `PAYMENT-RESPONSE` e o dado.
- **Carteira do seller** ([ADR 0007](../../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)): a usuária cria a carteira e informa só o endereço. Ele entra como `SELLER_PAY_TO` nos comandos locais e na evidência, nunca num `.env` versionado.
- **Auditoria:** o Event history do CloudTrail, grátis por 90 dias, mostra `AssumeRole` e `Sign` com o principal e o horário. Não há trail nem bucket S3.
- **Evidência:** fica em `docs/evidencias/unidade-4.md`, com o resumo e o link na seção 5 do README.

## Decisões de teste

- **Unitário (sem AWS):** o signer roda contra um KMS simulado, que assina com uma chave secp256k1 local e devolve DER como o KMS.
  - O teste confere que a assinatura recupera o endereço derivado, inclusive quando o `s` sai alto.
  - Também cobre a derivação do endereço a partir da chave pública em DER e a recusa de cada campo da oferta (rede, ativo, `payTo`, valor) sem chamar o KMS.
- **Consistência:** um teste confere que rede, ativo e valor máximo do `buyer` batem com os do catálogo do seller.
- **Infra:** o cdk-nag sintetiza sem achados pendentes. Os testes da stack conferem:
  - tipo, uso e retenção da chave;
  - a ausência de `kms:*` para a conta;
  - o `Deny` de `kms:Sign` fora da role;
  - que a role só confia em humano com o contexto.
- **Verificação manual documentada:** deploy, leitura do endereço, faucet, primeira compra e consulta ao CloudTrail, todos executados pela usuária.
- O CI nunca toca a AWS.

## Fora de escopo

- Teto, saldo, reservas e bloqueio sob concorrência (Unidade 5).
- Buyer como Lambda e role assumida pelo serviço (Unidades 6 e 9).
- Deploy do seller (Unidade 9).
- Trail do CloudTrail com bucket S3 e retenção longa.
- Carteira do seller no KMS ([ADR 0007](../../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)).
- AgentCore Payments: usa carteiras da Coinbase ou da Stripe, não chave no KMS.
