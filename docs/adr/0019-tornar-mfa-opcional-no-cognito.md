# 0019 — Tornar MFA opcional no Cognito

Status: aceita

Data: 2026-12-15

## Contexto

O [ADR 0016](0016-entrar-com-cognito-por-convite-e-mfa.md) configurou MFA TOTP obrigatória (`Mfa.REQUIRED`) no user pool do Cognito. Durante o uso real e os testes locais do frontend, a obrigatoriedade do aplicativo autenticador adicionou atrito desnecessário para um ambiente de demonstração com poucos convidados, senha forte (12+ caracteres) e saldo pequeno de USDC de teste. O enunciado do desafio exige apenas Cognito com cadastro público desabilitado e acesso somente por convite.

## Decisão

Alterar o user pool para **MFA opcional (`Mfa.OPTIONAL`)** mantendo apenas TOTP (`otp: true`, `sms: false`) como segundo fator suportado e suprimindo a regra `AwsSolutions-COG2` do cdk-nag com justificativa explícita. Substitui em parte o [ADR 0016](0016-entrar-com-cognito-por-convite-e-mfa.md) (cadastro só por convite, Hosted UI com PKCE, cliente público e validação de access token continuam valendo).

## Alternativas consideradas

- **Manter MFA obrigatória (`Mfa.REQUIRED`):** maior proteção contra senha vazada, mas exige cadastro de aplicativo autenticador no primeiro acesso de toda pessoa convidada ou avaliadora.
- **Desligar MFA completamente (`Mfa.OFF`):** igual em atrito no login, mas impede ativar TOTP caso algum convidado queira usar depois.

## Consequências

- A mudança atualiza `MfaConfiguration` no user pool existente sem recriar o recurso nem apagar usuários.
- No primeiro acesso, o convidado apenas troca a senha provisória e já entra na aplicação.
- O risco de senha comprometida continua limitado pelo convite fechado, política de senha forte (12+ caracteres), teto por tarefa e saldo pequeno de USDC de teste na carteira.
