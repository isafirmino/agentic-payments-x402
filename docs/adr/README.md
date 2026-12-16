# Registro de decisões (ADR)

Um ADR (*Architecture Decision Record*) registra uma decisão e o porquê dela, para que ninguém precise adivinhar depois. Cada decisão fica num arquivo `NNNN-titulo-curto.md`, copiado de [`TEMPLATE.md`](TEMPLATE.md).

## Quando abrir um ADR

Abra um ADR quando a decisão:

- muda um **contrato entre serviços** (formato de uma rota, payload entre o buyer e o agente, esquema de dados compartilhado);
- introduz ou troca uma **dependência externa** (biblioteca relevante, facilitador x402, modelo, serviço AWS);
- define uma **regra de negócio difícil de reverter** (teto, reservas, validação antes de assinar);
- trata de **segurança ou custódia** (quem pode assinar, onde fica a chave, permissões);
- escolhe entre **abordagens concorrentes** quando a escolha não é óbvia só de olhar o código;
- **diverge do enunciado** ou preenche algo que ele não define.

Não precisa de ADR: correção de bug, refatoração que não muda contrato nem comportamento, ou detalhe contido num único módulo. Na dúvida, escreva: é mais barato que perder o porquê daqui a duas semanas.

## Ciclo de vida

- **proposta:** escrita e ainda não aprovada pelo humano;
- **aceita:** aprovada; vale até ser substituída;
- **substituída por ADR-NNNN:** um ADR novo reverteu a decisão. O antigo não é apagado nem reescrito;
- **substituída em parte por ADR-NNNN:** um ADR novo reverteu só a parte que ele nomeia; o resto continua aceito.

## Índice

| ADR | Título | Status |
|---|---|---|
| [0001](0001-limitar-teto-a-um-usdc-por-tarefa.md) | Limitar o teto a 1,00 USDC de teste por tarefa | aceita |
| [0002](0002-medir-kpi-contra-duas-estrategias-fixas.md) | Medir o KPI contra duas estratégias fixas | aceita |
| [0003](0003-usar-typescript-e-python-por-pacote.md) | Usar TypeScript e Python, com um pacote por parte | aceita |
| [0004](0004-exigir-checks-sem-aprovacao-obrigatoria.md) | Exigir os checks na main, sem aprovação obrigatória no PR | aceita |
| [0005](0005-servir-o-seller-com-hono-em-lambda.md) | Servir o seller com Hono em Lambda | aceita |
| [0006](0006-fixar-dados-do-seller-em-grade-semanal.md) | Fixar os dados do seller em grade semanal relativa a hoje | aceita |
| [0007](0007-receber-em-carteira-do-seller-fora-do-kms.md) | Receber numa carteira do seller fora do KMS | aceita |
| [0008](0008-custodiar-a-chave-do-buyer-no-kms.md) | Custodiar a chave do buyer no KMS com assinatura só pela role de pagamento | aceita |
| [0009](0009-usar-us-east-1-na-conta-do-desafio-1.md) | Usar a região us-east-1 na mesma conta do Desafio 1 | aceita |
| [0010](0010-confirmar-gastos-so-pela-blockchain.md) | Confirmar gastos só pela blockchain | aceita |
| [0011](0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md) | Guardar o orçamento em tabela única com reserva atômica | substituída em parte por 0012 |
| [0012](0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md) | Proteger o teto pela fronteira entre agente e buyer, não pelo IAM da tabela | aceita |
| [0013](0013-separar-agente-e-buyer-por-contrato-http.md) | Separar agente e buyer por um contrato HTTP | aceita |
| [0014](0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md) | Decidir a compra pelo modelo, com critérios explícitos e total pelo código | aceita |
| [0015](0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md) | Autenticar na API e levar só a tarefa adiante | aceita |
| [0016](0016-entrar-com-cognito-por-convite-e-mfa.md) | Entrar com Cognito, por convite e com MFA | substituída em parte por 0019 e 0023 |
| [0017](0017-liquidar-pelo-facilitador-do-payai.md) | Liquidar pelo facilitador do PayAI | aceita |
| [0018](0018-construir-o-frontend-com-react-vite-e-token-em-memoria.md) | Construir o frontend com React, Vite e token em memória | substituída em parte por 0023 |
| [0019](0019-tornar-mfa-opcional-no-cognito.md) | Tornar MFA opcional no Cognito | aceita |
| [0020](0020-publicar-servicos-com-function-urls-e-agentcore.md) | Publicar serviços com Lambda Function URLs, ECR e Bedrock AgentCore | aceita |
| [0021](0021-transmitir-a-resposta-e-as-etapas-do-agente.md) | Transmitir a resposta e as etapas do agente | aceita |
| [0022](0022-reservar-passeio-simulado-com-saldo-em-reais.md) | Reservar passeio simulado com saldo em reais e confirmação do passageiro | aceita |
| [0023](0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md) | Entrar pelo cartão da Astra, direto no Cognito | aceita |
| [0024](0024-medir-o-kpi-com-pagamento-simulado.md) | Medir o KPI com o agente real e pagamento simulado | proposta |
