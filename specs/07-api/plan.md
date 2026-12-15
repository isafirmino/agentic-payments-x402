# Plano técnico — API do buyer e acesso

Guia de implementação; o contrato é o [`spec.md`](spec.md).

| Ordem | Task                                    | O que muda                                                                                                                                                                                                      |
| ----- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | #46 User pool só por convite            | `infra/lib/acesso.ts` (construct `Acesso`) na stack `AgenticPayments`: user pool, domínio, cliente público e saídas com os ids. Testes de template e passo a passo do convite em `infra/README.md`.             |
| 2     | #47 Rotas com validação do access token | Pacote `api/`: `src/token.ts` (`aws-jwt-verify`), `src/app.ts` (Hono), `POST /tarefas`, `GET /tarefas/{id}`, servidor local e handler de Lambda. Job `api` no CI e Dependabot. Contrato em `contrato/api.json`. |
| 3     | Nova: mensagens pela API                | `src/agente.ts` (cliente do fluxo SSE do container) e `POST /tarefas/{id}/mensagens`. Exemplos da invocação em `contrato/agente.json`, verificados no `agent/` e no `api/`.                                     |
| 4     | #48 Teto por CLI                        | `api/src/cli/`: login com PKCE e retorno local, `--teto`, conversa e resumo.                                                                                                                                    |
| 5     | #49 Testes de acesso                    | Matriz de tokens recusados em todas as rotas, sem tarefa, agente ou compra. Evidência em `docs/evidencias/unidade-7.md`.                                                                                        |

## Reaproveitar

- `buyer/src/tarefa.ts` (`createTarefa`, `getTarefa`, `ID_DA_TAREFA`), `buyer/src/teto.ts` (`parseTeto`, `TETO_PADRAO`) e `buyer/src/reserva.ts` (`listReservas`), pela dependência `file:../buyer`. O CI do `api/` instala também o `buyer/`.
- `buyer/src/servico.ts` como modelo de erros tipados, limite de corpo e log.
- `agent/agente/app.py`: `{tarefaId, pergunta}`, sessão no cabeçalho, trechos de texto e evento final `{"resumo"}`.

## Cuidados

- O id de sessão do AgentCore precisa de pelo menos 33 caracteres, segundo o que conhecemos do serviço; o UUID da tarefa tem 36. Confirmar na documentação na Unidade 9.
- Sem validação do `aud`: o access token do Cognito traz `client_id`, que a biblioteca confere.
- O prefixo do domínio do Cognito é único na região. Se o padrão estiver em uso, a operadora passa outro por contexto do CDK.
- Desconectar da API não cancela o turno no agente (Notas da #44 em [`specs/06-agente/plan.md`](../06-agente/plan.md)).

## Notas da #46

- O construct `Acesso` entra na stack `AgenticPayments`. O `cdk diff` da operadora passa a mostrar também o user pool, o domínio, o aplicativo e a aparência da tela.
- A versão nova da tela de login só abre com um estilo associado ao aplicativo; `CfnManagedLoginBranding` associa o padrão do Cognito.
- O CDK omite `ExplicitAuthFlows` quando `authFlows` está vazio, e o Cognito então liga fluxos por conta própria. Por isso a lista é posta direto no recurso, só com `ALLOW_REFRESH_TOKEN_AUTH`: senha por API (`USER_PASSWORD_AUTH`, `USER_SRP_AUTH`) fica desligada (o [ADR 0023](../../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md) ligou `USER_PASSWORD_AUTH`). Falta confirmar no login real que a tela funciona assim.
- Um aplicativo serve à tela e à CLI. O retorno da tela usa `localhost:5173` e o da CLI, `127.0.0.1:8976`, para o navegador não resolver `localhost` para `::1`, onde a CLI não escuta. `infra/lib/acesso.ts` é a referência dos dois; a tela precisa de porta fixa (`strictPort` no Vite). A Unidade 9 acrescenta o endereço publicado.
- O login ignora maiúsculas no e-mail (`signInCaseSensitive: false`). Isso não muda depois da criação sem recriar o user pool.
- O cdk-nag desta versão não tem a regra COG3; a equivalente é a COG8, que pede o plano Plus, suprimida com motivo.
- O Cognito não obriga o PKCE num cliente público: só confere quando recebe o `code_challenge`. A #48 e a Unidade 8 precisam enviar `code_challenge` S256 e `state`, com teste.
- O access token vale 1 hora e continua aceito até vencer, mesmo depois de remover a pessoa: a API confere a assinatura, sem perguntar ao Cognito a cada pedido.

## Notas da #47

- **Reuso do buyer:** `"buyer": "file:../buyer"`, com importação direta dos arquivos (`buyer/src/tarefa.js`), sem build nem `exports` no `buyer/`. O npm cria um link, e as dependências dos módulos do buyer vêm do `buyer/node_modules`. Por isso o `buyer/` é instalado antes do `api/`, aqui e no CI.
- **Sem KMS:** `test/fronteira.test.ts` segue as importações a partir de `api/src` e fixa os cinco módulos do buyer alcançados (`config`, `precos`, `reserva`, `tarefa` e `teto`). Ela cobre importação, não permissão: quem impede a assinatura na AWS é a role da API (Unidade 9).
- **Lockfile:** o `api/package-lock.json` copia a lista de dependências do `buyer/`. Se o `buyer/` mudar de versão sem atualizar essa cópia, o `npm ci` do `api/` continua passando (testado), porque as dependências reais vêm do lockfile do `buyer/`. `@aws-sdk/client-dynamodb` e `lib-dynamodb` ficam na mesma versão nos dois pacotes.
- **Empacotamento na Unidade 9:** a Lambda precisa de um bundle, com o `buyer/` instalado antes. Um zip só do `api/` leva um link quebrado e arquivos `.ts`. Na revisão, o esbuild em CJS carregou e respondeu `401`; em ESM, só funciona com `createRequire` no banner. Testar o arquivo empacotado.
- **Autenticação:** `authenticateUsuario` vale para tudo sob `/tarefas`, inclusive rota desconhecida, antes de ler o corpo. As rotas novas, como a de mensagens (#140), já nascem protegidas, e só precisam acrescentar `checkDonoDaTarefa`, que põe a tarefa no contexto.
- **Respostas de login:** todo `401` é igual; o log separa `ausente`, `vencido` e `recusado`. Falha ao buscar ou ler o JWKS é `503`. Depois de um `kid` desconhecido, a biblioteca espera 10 s para buscar as chaves de novo, e nesse tempo outra chave nova também recebe `401`; as chaves já guardadas continuam valendo.
- **Emissor:** o `aws-jwt-verify` 5.2.1 aceita os dois formatos de emissor do mesmo user pool, o regional e o `issuer-cognito-idp`.
- **Tarefa inconsistente:** `getTarefa` não diz de quem é uma tarefa com dados inválidos. A API responde o mesmo `404`, para não revelar que ela existe, e o log traz `tarefa_inconsistente`.
- **Log:** a rota aparece como modelo (`/tarefas/{id}`), e o id da tarefa só entra se for um UUID. Caminho livre, query, `sub` e token ficam fora.
- **Para a Unidade 9:** limitar a quantidade de pedidos, porque a biblioteca não faz pausa quando a busca do JWKS falha, e tokens forjados prenderiam a execução por alguns segundos cada; e conferir que o gateway barra cabeçalho com caractere de controle, que o adaptador da Lambda registraria no log.
- **CORS:** a requisição prévia (`OPTIONS`) é respondida antes da autenticação, porque o navegador não manda o token nela. Sem `ORIGEM_DO_FRONTEND`, nenhum cabeçalho de CORS é enviado.

## Notas da #140

- A rota confere, nesta ordem: token, `Content-Type`, tamanho, dono da tarefa e corpo. Só então chama o agente.
- O resumo do agente vem do buyer, com a blockchain conferida. Quando falta, a API relê a tarefa e as reservas depois do turno, para não mostrar o saldo de antes da compra, e avisa que ele não foi conferido na blockchain.
- O prazo de 290 s vale localmente; o `fetch` do Node desiste aos 300 s, com outro erro. O limite da AWS e o streaming ficam para a Unidade 9.
- Se o turno falha depois de escrever parte do texto, esse trecho é descartado: a resposta traz só o erro e o resumo.
- **Para a Unidade 9:** o AgentCore não é só outra `AGENTE_URL`: pede caminho com o ARN do runtime e assinatura SigV4. Trocar o invocador (`InvocarAgente`), rever o mapa de status (um `429` hoje vira `resposta_invalida`) e tornar o endereço obrigatório na Lambda, sem o padrão local. Se o limite de tempo da AWS exigir streaming ou processamento assíncrono, o contrato muda e pede ADR.
- `contrato/agente.json` é verificado dos dois lados: o `agent/` gera os eventos, e o `api/` os lê.
- O agente continua aceitando chamadas de qualquer processo da máquina até a Unidade 9 (ADR 0015).

## Notas da #48

- **Camadas:** `conversar.ts` só liga as dependências reais; `run-comando.ts` segue a ordem teto → configuração → login → tarefa → conversa. Do `buyer/`, a CLI importa diretamente só `teto.ts`. `test/fronteira.test.ts` passou a varrer também as subpastas de `api/src`.
- **HTTP sem `fetch`:** o `fetch` do Node desiste depois de 5 minutos sem cabeçalhos de resposta, e o prazo de uma mensagem é de 6. `send-pedido.ts` usa `node:http` e `node:https`, que não têm esse limite nem seguem redirecionamento, com uma conexão nova por pedido.
- **Retorno do login:** só conta um `GET /entrar` com o `Host` local exato e o `state` certo. Um erro do Cognito sem `state` também é ignorado, para outra página não cancelar o login; nesse caso o navegador orienta a encerrar com Ctrl+C. Falta conferir no login real se o Cognito devolve o `state` nos erros.
- **Dúvida sobre compra:** falha de rede, prazo, resposta fora do contrato e `5xx` que não seja do agente levam ao mesmo aviso e à leitura do resumo. Os motivos do agente também, mesmo com resumo, menos `falha_no_turno`: nos outros, ele ainda pode estar comprando. Só um `4xx` com o erro tipado da API quer dizer que o turno não começou; sem ele, pode ter vindo de um intermediário.
- **Ctrl+C durante a resposta:** a CLI deixa de esperar e mostra o resumo, mas o turno continua no agente. Uma compra posterior não aparece nesse resumo.
- **Digitação durante a espera:** é descartada com aviso, para uma pergunta repetida por impaciência não virar outra compra logo depois de uma falha.
- **Textos de fora:** perdem sequências de terminal, caracteres de controle e de direção de texto, e são cortados em 20.000 caracteres (resposta) ou 300 (demais campos). Cada linha da resposta do agente sai com uma margem (`│ `), já quebrada na largura do terminal, para não imitar o resumo.
- **Refresh token:** o Cognito o envia junto, e a CLI o descarta sem usar nem revogar.
- **Para a Unidade 8:** a tela reaproveita o contrato e o comportamento, não o código (ADR 0003): `contrato/api.json` nos testes, a classificação das falhas, nunca reenviar um `POST`, esperar mais que os 290 s da API, pedir novo login no `401` e mostrar a resposta como texto, nunca HTML.
- **Para a Unidade 9:** o bundle parte de `lambda.ts`, que não alcança a CLI (testado).
