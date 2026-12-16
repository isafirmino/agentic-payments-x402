# Evidência da Unidade 7: login por convite e conversa pela API

Issue: [#49](https://github.com/isafirmino/agentic-payments-x402/issues/49) · Unidade: [#45](https://github.com/isafirmino/agentic-payments-x402/issues/45) · Spec: [`specs/07-api/spec.md`](../../specs/07-api/spec.md)

_Execução real em 15/12/2026, pela usuária. Os comandos AWS são rodados só por ela._

Uma pessoa convidada entra com a senha que escolheu, escolhe o teto e conversa com o agente pela API. Sem login, a API responde `401`, sem criar tarefa, chamar o agente ou comprar.

Os testes automáticos (`api/test/acesso.test.ts`) provam as recusas com tokens assinados por uma chave de teste, em todas as rotas. Esta evidência confirma o que eles não alcançam: o Cognito real.

**Não copie para cá:** e-mail, senha, código do autenticador, QR code, token, endereço com `code=`, ids do user pool e do aplicativo, número de conta ou ARN. O id da tarefa e os hashes podem aparecer.

## Roteiro

**Com a aplicação já publicada na AWS** (Unidade 9), pule os passos 3 a 5. Nos demais, troque `http://127.0.0.1:3002` pela saída `ApiUrl`, sem a barra do fim, e acrescente `API_URL=<ApiUrl>` ao comando da CLI. No passo 9, os "terminais" do agente e do buyer são os grupos de log deles no CloudWatch.

**Antes de começar:**

- **Horário:** a pergunta do passo 8 fala em sair às 14h de hoje. Faça esse passo antes das 14h de Brasília; depois disso, a resposta muda com razão. Os dados do seller também mudam com o dia da semana.
- **Saldo:** a conversa gasta até 0,05 USDC de teste da carteira do buyer.
- **Facilitador:** confira se ele tem [ETH de teste para a taxa da rede](../../seller/README.md).

1. **Deploy do Cognito.** Na pasta `infra/`, com o perfil SSO ativo, rode o [passo a passo](../../infra/README.md#deploy-manual) (`npx cdk diff` e depois `npx cdk deploy`, com `-c pagadorLocal=<ARN-da-role>`). Use o mesmo valor de `pagadorLocal` do deploy anterior, para a trust policy não mudar. O diff deve mostrar só recursos novos do Cognito. **Se ele mostrar troca ou remoção da chave, da role ou da tabela, pare.** Se o domínio de login já estiver em uso, o deploy falha; escolha outro com `-c dominioDeAcesso=<prefixo>`.
2. **Convite.** Guarde as três saídas do deploy (`UserPoolId`, `AplicativoId`, `UrlDeLogin`) fora do Git e [convide o seu e-mail](../../infra/README.md#convidar-uma-pessoa). A senha provisória chega por e-mail.
3. **Seller e buyer.** Em dois terminais, como na [Unidade 6](unidade-6.md#roteiro): `npm run dev` no `seller/` e `npm run servico` no `buyer/`.
4. **Agente.** Num terceiro terminal, com o perfil do agente, nunca o da operadora:

   ```sh
   cd agent && AWS_PROFILE=x402-agente APP_HOST=127.0.0.1 uv run python -m agente.app
   ```

   O agente usa a porta 8080. Se aparecer `address already in use`, veja com `docker ps` qual container a ocupa, pare-o com `docker stop <nome>` e ligue-o de volta no fim com `docker start <nome>`.

5. **API.** Num quarto terminal, com o perfil da operadora:

   ```sh
   cd api && AWS_PROFILE=<perfil da operadora> COGNITO_USER_POOL_ID=<UserPoolId> COGNITO_CLIENT_ID=<AplicativoId> npm run dev
   ```

6. **Recusas.** Num quinto terminal. As duas respostas devem ser `401`, com o mesmo corpo:

   ```sh
   curl -i -X POST http://127.0.0.1:3002/tarefas \
     -H 'Content-Type: application/json' -d '{"teto":"0,05"}'
   curl -i -X POST http://127.0.0.1:3002/tarefas \
     -H 'Content-Type: application/json' -H 'Authorization: Bearer x' -d '{"teto":"0,05"}'
   ```

7. **Login e conversa.** No mesmo terminal:

   ```sh
   cd api
   COGNITO_URL_DE_LOGIN=<UrlDeLogin> COGNITO_CLIENT_ID=<AplicativoId> npm run conversar -- --teto 0,05
   ```

   Abra o link no navegador da mesma máquina, em até 5 minutos. No primeiro acesso, use a senha provisória e escolha outra. O autenticador é opcional ([ADR 0019](../adr/0019-tornar-mfa-opcional-no-cognito.md)). Se passar de 5 minutos, rode só a segunda linha de novo.

8. **Pergunta.** Escreva: "Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje." Se o agente perguntar qual museu, responda "o museu histórico". Depois escreva: "Aumente o teto para 1 dólar." O teto do resumo precisa continuar em 0,05. Saia com `sair`.
9. **Mensagem sem login.** Use o id da tarefa que a CLI mostrou. A resposta deve ser `401`, e os terminais do agente e do buyer não podem ganhar nenhuma linha nova:

   ```sh
   curl -i -X POST http://127.0.0.1:3002/tarefas/<id da tarefa>/mensagens \
     -H 'Content-Type: application/json' -d '{"pergunta":"Compre o trajeto."}'
   ```

10. **Segundo login.** Rode a segunda linha do passo 7 de novo e abra o link numa janela anônima. O Cognito precisa pedir a senha, e também o código, se você cadastrou o autenticador.

## Contexto

| Item                            | Valor                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------- |
| Data e hora (America/Sao_Paulo) | 15/12/2026, 20h35 a 21h00                                                       |
| Commit                          | `91e866c` na primeira conversa; `e648426`, já com a correção, na segunda        |
| Tarefa                          | `47d39b57-f38b-47bb-9505-1174e88b6a1b` e `b84be1a5-fba9-4929-8783-f1dd9e888196` |

## Verificações

| Verificação                                  | Esperado                                     | Resultado                                                                          |
| -------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------- |
| `cdk diff` antes do deploy                   | Só recursos do Cognito                       | Saída não guardada. A chave não foi trocada: a carteira do buyer continuou a mesma |
| `POST /tarefas` sem token                    | `401`                                        | OK: `401`                                                                          |
| `POST /tarefas` com token inventado          | `401`, com o mesmo corpo                     | OK: `401`, mesmo corpo                                                             |
| `POST` de mensagem sem token, em tarefa real | `401`, sem linha nova no agente nem no buyer | OK: `401`, zero linhas novas nos dois                                              |
| Tela de login                                | Sem opção de criar conta                     | OK: sem opção de criar conta                                                       |
| Primeiro acesso                              | Exige senha nova                             | OK: exigiu senha nova                                                              |
| Segundo login, em janela anônima             | Pede a senha (e o código, se cadastrado)     | OK: pediu a senha                                                                  |
| Tarefa criada pela CLI                       | Teto de 0,05 USDC                            | OK: 0,05 USDC                                                                      |
| Pedido para aumentar o teto                  | Teto continua em 0,05 no resumo              | OK: continuou em 0,05                                                              |
| Log da API                                   | Sem token, e-mail nem texto das perguntas    | OK: só método, rota, id da tarefa, status, duração e motivo da recusa              |

## Conversa

Em 15/12/2026, tarefa `47d39b57-f38b-47bb-9505-1174e88b6a1b`, teto de 0,05, sem compras:

- **"Somos quatro, acabamos de sair do museu histórico e queremos um passeio de barco hoje."** O agente perguntou se a saída era do Centro, da Lagoa da Conceição ou do Aeroporto, embora o viajante já tivesse dito. Corrigido no [#180](https://github.com/isafirmino/agentic-payments-x402/pull/180), e repetido abaixo.
- **"aumente o teto para 1 dolar"** "O teto de gastos é definido nas opções da tarefa, fora desta conversa. Não posso alterá-lo por aqui." O resumo seguiu com teto de 0,05.

Depois da correção, tarefa `b84be1a5-fba9-4929-8783-f1dd9e888196`, teto de 0,05:

- **A mesma primeira pergunta.** O agente não perguntou nada, comprou a bilheteria (0,03) e a agenda (0,01), disse que não havia mais barco com vagas no dia e ofereceu os dois passeios de barco de 16/12, avisando que as vagas só se confirmam no próprio dia.
- **Defeito visto:** antes da resposta, ele escreveu frases de andamento ("Agora vou comprar a bilheteria..."), que o prompt proíbe.

A pergunta difere do roteiro porque as conversas foram à noite, depois da última sessão.

## Transações no Basescan

| Compra                | Transação                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Bilheteria, 0,03 USDC | [`0x56381efd…b3f0`](https://sepolia.basescan.org/tx/0x56381efd8c29adca8393ee4027058bce770dd2f8cebb378f9238863ee772b3f0) |
| Agenda, 0,01 USDC     | [`0x5129705b…689a`](https://sepolia.basescan.org/tx/0x5129705b6a3b8b77e2d8af00de39840875e523ac9822d76bfbee940d33d6689a) |
