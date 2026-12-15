# api

API autenticada na frente do agente, em Hono: cria a tarefa com o teto que o convidado escolher, leva as mensagens ao agente e mostra o resumo. É a única entrada de usuários ([ADR 0015](../docs/adr/0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md), [ADR 0016](../docs/adr/0016-entrar-com-cognito-por-convite-e-mfa.md)). Spec: [`specs/07-api/spec.md`](../specs/07-api/spec.md).

| Comando                    | O que faz                                                            |
| -------------------------- | -------------------------------------------------------------------- |
| `npm --prefix ../buyer ci` | Instala o `buyer/`, de onde vêm a tarefa, o teto e as reservas       |
| `npm ci`                   | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`)  |
| `npm run dev`              | Sobe a API em `http://127.0.0.1:3002` (AWS real ao usar a tabela)    |
| `npm run conversar`        | CLI: entra com o Cognito, cria a tarefa com o teto e abre a conversa |
| `npm run check`            | Formatação, lint, tipos e testes com cobertura mínima de 80%         |

## Configuração

| Variável               | Obrigatória | O que é                                                                                                                                           |
| ---------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COGNITO_USER_POOL_ID` | Sim         | Id do user pool, em `us-east-1`. Não é segredo.                                                                                                   |
| `COGNITO_CLIENT_ID`    | Sim         | Id do cliente público do user pool. Token de outro cliente é recusado. Não é segredo.                                                             |
| `API_PORT`             | Não         | Porta do servidor local, inteiro de 1 a 65535 (padrão: `3002`). Ignorada na Lambda.                                                               |
| `AGENTE_URL`           | Não         | Origem do agente (padrão: `http://127.0.0.1:8080`). `https`, ou `http` só em endereço local.                                                      |
| `AGENTE_RUNTIME_ARN`   | Só na AWS   | ARN do runtime do agente no AgentCore. Com ele, `AGENTE_URL` não é usada.                                                                         |
| `ORIGEM_DO_FRONTEND`   | Não         | Única origem aceita pelo CORS. `https`, ou `http` só para `localhost`, sem caminho, credenciais, query ou fragmento. Sem ela, nenhuma é liberada. |

A API se recusa a iniciar se a configuração for inválida. Região e nome da tabela vêm do `buyer/src/config.ts`. Localmente, a tabela é acessada com o perfil da AWS ativo no terminal.

```bash
COGNITO_USER_POOL_ID=us-east-1_Exemplo12 COGNITO_CLIENT_ID=cliente1exemplo npm run dev
curl -i -X POST 127.0.0.1:3002/tarefas   # 401: sem token
```

## Rotas

| Rota                                          | O que faz                                                                                                                   |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `POST /tarefas`                               | Cria a tarefa do usuário, com `{teto?}` em texto decimal (`"0,05"`); `201`                                                  |
| `POST /tarefas/{id}/mensagens`                | Leva `{pergunta}` ao agente e devolve `{resposta, resumo}`, ou o fluxo com as etapas a quem pede `text/event-stream`; `200` |
| `GET /passageiro`                             | Saldo fictício em reais e reservas de passeio da pessoa; `200`                                                              |
| `POST /tarefas/{id}/reservas`                 | Reserva a oferta `{ofertaId}` indicada na conversa, se couber no saldo; `201`                                               |
| `POST /passageiro/reservas/{id}/cancelamento` | Cancela antes do horário e devolve o valor; `200`                                                                           |
| `GET /tarefas/{id}`                           | Teto, saldos e compras gravadas da tarefa, sem conferir a blockchain; `200`                                                 |

Formatos, erros e exemplos verificados nos testes: [`contrato/README.md`](../contrato/README.md#api).

## Acesso

1. **Login** (`src/token.ts`): só `Authorization: Bearer`, nunca cookie ou URL. O `aws-jwt-verify` confere assinatura, emissor, validade, uso `access` e id do cliente. Isso acontece antes de ler o corpo e de acessar a tabela, em qualquer rota sob `/tarefas`. Token ausente ou recusado recebe sempre o mesmo `401`. Se as chaves públicas do Cognito não puderem ser buscadas, a resposta é `503`.
2. **Dono** (`src/acesso.ts`): o `sub` do token é gravado na criação da tarefa e conferido em cada leitura. Tarefa de outra pessoa, inexistente ou com id malformado recebem o mesmo `404`.
3. **Teto:** só é definido na criação. Nenhuma rota o altera.

A API não importa nada do KMS, do STS nem do x402; `test/fronteira.test.ts` confere todas as importações, inclusive as que passam pelo `buyer/`.

Cada pedido gera uma linha JSON de log com método, rota, status, duração e, se houver, o id da tarefa e o motivo da recusa. Token, usuário, corpo e query nunca entram no log.

## Mensagens

`src/agente.ts` chama `POST /invocations` do agente com a tarefa como id da sessão. O token e o usuário ficam na API.

- **Prazo:** 290 s, abaixo dos 300 s em que o `fetch` do Node desiste sozinho. Passado esse tempo, a API responde `502`, mas o agente pode continuar trabalhando e comprando, dentro do teto.
- **Sem repetição:** a API nunca repete a chamada, porque ela pode comprar.
- **Resumo:** vem do buyer, pelo agente. Se ele não vier, a API lê o que está gravado na tabela, sem conferir a blockchain. Só é `null` quando a tabela também falha.
- **Resposta do agente:** tem tamanho e formato conferidos. Conteúdo fora do contrato vira `502`, sem ser repassado.

Para conversar de verdade, são quatro processos: seller, buyer (`npm run servico`), agente (`agente.app`, com o perfil `x402-agente`) e API (perfil da operadora).

## CLI

`npm run conversar -- --teto 0,05` usa as mesmas rotas pelo terminal. Sem `--teto`, vale o padrão da API. A API precisa estar no ar.

| Variável               | Obrigatória | O que é                                                                                                  |
| ---------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `COGNITO_URL_DE_LOGIN` | Sim         | URL `https` completa da tela de login, sem caminho (saída `UrlDeLogin` da stack)                         |
| `COGNITO_CLIENT_ID`    | Sim         | O mesmo id usado pela API (saída `AplicativoId`)                                                         |
| `API_URL`              | Não         | Endereço da API, sem caminho: `https`, ou `http` só na própria máquina (padrão: `http://127.0.0.1:3002`) |

```bash
COGNITO_URL_DE_LOGIN=https://exemplo.auth.us-east-1.amazoncognito.com COGNITO_CLIENT_ID=cliente1exemplo npm run conversar -- --teto 0,05
```

1. O comando confere o teto e a configuração e mostra o link de login. Abra-o no navegador da mesma máquina, em até 5 minutos. O retorno chega em `127.0.0.1:8976`; a senha e o código da MFA ficam só na tela do Cognito.
2. Cada linha é uma pergunta, de até 2000 caracteres. O que for digitado ou colado durante a espera é descartado, com aviso; só a entrada vinda de um arquivo ou pipe forma fila. A resposta vem com as compras e os saldos, e pode demorar até 6 minutos.
3. `sair`, Ctrl+D ou Ctrl+C encerram com o resumo final. Um segundo Ctrl+C sai na hora.

O access token fica só na memória do processo e vence em 1 hora. Depois disso, rode o comando de novo: ele cria outra tarefa, com outra conversa e outro teto. Nenhum `POST` é repetido sozinho. Se a resposta de uma pergunta não chegar, o comando avisa que pode ter havido compra e lê o resumo da tarefa.

## Lambda

`src/lambda.ts` expõe o mesmo aplicativo como handler, atrás de uma Function URL pública ([ADR 0020](../docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)). `npm run build:lambda` gera o bundle. Na AWS, o agente é chamado pelo AgentCore, com `AGENTE_RUNTIME_ARN` no lugar de `AGENTE_URL`; a stack preenche as variáveis. Deploy em [`infra/`](../infra/README.md#publicar-a-aplicação).
