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
