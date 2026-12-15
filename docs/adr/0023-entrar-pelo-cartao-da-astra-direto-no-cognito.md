# 0023 — Entrar pelo cartão da Astra, direto no Cognito

Status: aceita

Data: 2026-12-15

## Contexto

O login abria a tela pronta do Cognito, com aparência da AWS. A usuária quer que o cartão da página inicial vire e mostre o login ali mesmo. O enunciado pede Cognito, cadastro fechado e token validado na API; não pede a tela pronta.

## Decisão

A página chama o Cognito do navegador, por HTTPS: `InitiateAuth` com `USER_PASSWORD_AUTH` e, quando preciso, `RespondToAuthChallenge` para trocar a senha provisória ou informar o código do autenticador. A senha vai só para `cognito-idp.<região>.amazonaws.com`, com a região tirada da URL de login já configurada; nunca passa pela nossa API, não é guardada nem registrada. O access token continua só em memória, e o refresh token é descartado.

Substitui em parte o ADR 0016 (login só pela tela pronta e nenhum outro fluxo) e o ADR 0018 (PKCE no frontend). A CLI continua na tela do Cognito com PKCE.

## Alternativas consideradas

- **Tela do Cognito com a marca da Astra:** a senha não passaria pela nossa página, mas a pessoa ainda sairia dela, e o cartão não viraria.
- **`USER_SRP_AUTH`:** a AWS o descreve como mais seguro, porque a senha não vai na requisição. Exige uma biblioteca grande ou criptografia própria. Contra um script malicioso na página, que leria o campo, não muda nada.
- **Login pela nossa API:** a senha passaria por mais um serviço e pelos seus logs.

## Consequências

- Um XSS na página poderia ler a senha digitada. Por isso a página segue sem HTML vindo do agente, sem script de terceiros e sem Markdown externo.
- O cliente do Cognito passa a aceitar `ALLOW_USER_PASSWORD_AUTH`, também para quem chamar o serviço fora da página. Cadastro fechado, senha forte, bloqueio por tentativas e resposta que não revela se o e-mail existe continuam valendo.
- O token obtido assim traz o escopo `aws.cognito.signin.user.admin`: quem o roubasse poderia também mexer na própria conta da pessoa no Cognito, por até 1 hora. Ele fica só em memória, e a API continua usando apenas o `sub`.
- **Sair** descarta o token do navegador; não há mais ida ao `/logout`, e o token não é revogado antes de vencer.
- Os endereços de retorno e de saída do frontend saem do Cognito; fica só o da CLI.
- Quem esquece a senha depende da operadora: não há recuperação na página.
