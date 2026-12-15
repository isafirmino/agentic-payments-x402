# 0016 — Entrar com Cognito, por convite e com MFA

Status: substituída em parte por ADR-0019 e ADR-0023

Data: 2026-12-15

## Contexto

Os requisitos pedem Amazon Cognito com cadastro público desabilitado e access token em toda rota que inicia tarefa, configura o teto ou aciona o buyer. A tela (Unidade 8) e a CLI precisam de login, e quem entra pode gastar da carteira de teste.

## Decisão

- User pool com cadastro só pela administração e MFA por aplicativo autenticador (TOTP) obrigatória, sem SMS.
- Login pela tela pronta do Cognito, com código de autorização e PKCE, para a tela e a CLI. O cliente é público, sem segredo, e nenhum outro fluxo é habilitado.
- A API valida o access token com `aws-jwt-verify` e usa o `sub` como identidade. O id token não é aceito.
- O user pool fica na stack existente e é implantado pela operadora já na Unidade 7.

## Alternativas consideradas

- **Formulário de login próprio:** a senha e o código da MFA passariam pelo nosso código.
- **MFA opcional:** menos atrito para quem avalia, mas uma senha vazada bastaria para gastar. A usuária decidiu pela obrigatória.
- **Plano Plus, com proteção contra ameaças:** cobra por usuário, e o acesso é de poucas pessoas convidadas. A regra do cdk-nag que o pede é suprimida com esse motivo.
- **Validar o JWT à mão ou com biblioteca genérica:** é fácil esquecer uma conferência, como o uso do token ou o id do aplicativo.

## Consequências

- No primeiro acesso, cada convidado troca a senha provisória e cadastra o autenticador.
- Quem perde o autenticador depende da operadora para recuperar o acesso.
- Convite e remoção de usuários são comandos da operadora, documentados no `infra/README.md`.
- O id do user pool e o do cliente não são segredos, mas ficam em configuração, não no Git.
