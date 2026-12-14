# Plano técnico — Agente buyer

Duas frentes:
- no `buyer/`, em TypeScript: o serviço HTTP do contrato do ADR 0013 e o script que cria a tarefa;
- no `agent/`, em Python: pacote novo com Strands, ferramentas, prompt, chat no terminal e container do AgentCore.

Base reaproveitada do Desafio 1, verificada no disco:
- `strands-agents` 1.65 e `bedrock-agentcore` 1.26;
- identidade nas ferramentas por `invocation_state`, com `@tool(context=True)` e o parâmetro `tool_context`;
- modelo falso como subclasse de `strands.models.Model` que devolve eventos roteirizados;
- `BedrockAgentCoreApp` com `@app.entrypoint` e `stream_async`;
- container ARM64 com `python:3.12-slim` do ECR público e `uv` fixado.

Fatos a confirmar na implementação, com consulta externa autorizada pela usuária:
- versões atuais do `strands-agents`, do `bedrock-agentcore` e das ferramentas de verificação, respeitando uma idade mínima de 7 dias, como o `.npmrc`;
- disponibilidade do perfil `us.anthropic.claude-haiku-4-5-20251001-v1:0` em `us-east-1`;
- servidor HTTP do buyer: `node:http` puro ou Hono, que o seller já usa (ADR 0005), sem dependência nova se possível.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #123 Pacote `agent/` e pipeline Python | `agent/pyproject.toml` com uv, ruff, mypy e pytest; `agent/uv.lock`. Jobs de Python no `.github/workflows/pr.yml`, CodeQL de Python e Dependabot do uv. README do pacote. |
| 2 | #124 Serviço HTTP do buyer e criação da tarefa | `buyer/src/servico.ts`: `POST /tarefas/{tarefaId}/compras` e `GET /tarefas/{tarefaId}`, só em `127.0.0.1`, com o cliente pagador da Unidade 5 por compra.<br>`buyer/src/scripts/serve-compras.ts` (`npm run servico`) e `buyer/src/scripts/create-tarefa.ts` (`npm run criar-tarefa -- <teto>`).<br>`contrato/` na raiz, com exemplos de pedido e resposta em JSON, verificados no vitest. |
| 3 | #39 Ferramenta de consulta ao catálogo gratuito | `agent/agente/catalogo.py`: `consultar_catalogo`, com `GET /catalogo` no seller e validação por esquema. |
| 4 | #40 Ferramentas de compra das três rotas | `agent/agente/buyer.py`: cliente HTTP do contrato, verificado contra os exemplos de `contrato/`.<br>`agent/agente/ferramentas.py`: `comprar_agenda`, `comprar_bilheteria` e `comprar_trajeto`, com o id da tarefa vindo do `invocation_state`, dado validado por esquema por rota, recusa tipada e cache por conversa. |
| 5 | #41 Prompt de decisão | `agent/agente/prompt.py`: os critérios do ADR 0014, a regra de dado do fornecedor e o comportamento quando o teto bloqueia. |
| 6 | #42 Chat no terminal e resumo de compras | `agent/agente/conversa.py` e `uv run conversar --tarefa <id>`: streaming, histórico em memória e resumo do `GET /tarefas/{tarefaId}` anexado a cada turno. |
| 7 | #43 Testes do agente com modelo falso | Os quatro cenários da seção 8 de `docs/requisitos.md` como conversas roteirizadas, com buyer e seller falsos. Roteiro da ponta a ponta manual em `docs/evidencias/unidade-6.md`. |
| 8 | #44 Container do agente para o AgentCore | `agent/Dockerfile` e `agent/agente/main.py` com `BedrockAgentCoreApp`, testados localmente. O deploy fica para a Unidade 9. |

## Notas da #124

- Servidor em `node:http`, sem dependência nova: são duas rotas, e o roteamento cabe numa função. O serviço é uma função `Request → Response`, testada sem socket; o adaptador do `node:http` tem os próprios testes.
- Proteções que não estavam no plano, contra páginas do navegador (P10 não cobria esse caso): recusa de `Origin` e `Sec-Fetch-Site`, `Content-Type` obrigatório e `Host` fixo na porta. Estão na emenda ao ADR 0013.
- Recusa do seller antes do pagamento vira `422 consulta_recusada`. O texto dele vai num campo próprio (`mensagemDoSeller`), limitado a 200 caracteres e sem caracteres de controle; o agente o trata como dado do fornecedor (#40).
- Uma compra incerta só é decidida pela conferência depois do prazo da autorização mais 60 s (ADR 0010), então o resumo logo depois de uma falha do seller ainda a mostra como incerta.
- Os exemplos de `contrato/compras.json` foram gerados pelo serviço com fakes e conferidos à mão; `reservaId` e `criadaEm` variam a cada execução e o teste os normaliza.
- O `GET /tarefas/{id}` confere as reservas incertas, mas não busca hash: a busca pode passar de 20 leituras na RPC e rodaria a cada turno do chat (ADR 0010). O hash que faltar é preenchido pelo `npm run conferir`.
- A chamada ao seller tem limite de 60 s, e a sessão da role é renovada quando faltam 5 minutos, para que uma compra nunca termine com a credencial vencida.
- Falha do KMS vira `503 indisponivel`, e a recusa da segunda barreira (signer) vira `502 oferta_recusada`. Leitura do corpo que falha depois do pagamento vira `502 fornecedor` com a `compra`, nunca um `500` sem estado.
- Para a #40: o cliente nunca repete o `POST` (ele não é idempotente) e trata `502 fornecedor` com `compra` como possível gasto.
- Para a #44: dentro do Docker, `127.0.0.1` é o próprio container, e o buyer recusa outro `Host`. O teste local do container usa um buyer falso, ou `--network host`.

## Notas da #39

- `httpx` e `pydantic` entram como dependências diretas do `agent/`. Os dois já vinham com o `strands-agents` (`httpx` 0.29, `pydantic` 2.14), então não há pacote novo no lock.
- O esquema do catálogo mantém só o que o modelo usa para decidir. Os parâmetros em JSON Schema, a rota, a rede e o ativo ficam de fora: as ferramentas de compra (#40) já são tipadas, e rede e ativo são conferidos pelo buyer.
- O retrato `contrato/catalogo.json` liga o seller e o agente sem import entre pacotes: o seller confere o retrato, e o agente valida o retrato.
- `agente/fornecedor.py` marca todo dado do seller com o mesmo aviso, para as ferramentas de compra (#40) usarem o mesmo formato.
- O prazo do pedido ao catálogo é total (10 s), conferido a cada parte do corpo, além do limite de 5 s por operação do `httpx`: só o limite por operação deixaria um seller que goteja bytes segurar o agente por horas.
- Erros de ferramenta seguem `{"erro": {"tipo", "mensagem"}}`, alinhados ao `contrato/README.md`, para o prompt (#41) tratar um formato só.
- O "quando usar" do catálogo fica só no prompt (#41, ADR 0014); a descrição da ferramenta diz só o que ela faz e quanto custa.
- Para a #40: um teste compara a assinatura de cada ferramenta de compra com `parametros` de `contrato/catalogo.json` (nomes, obrigatórios, valores aceitos e formatos). Assim, mudança nos parâmetros do seller quebra o teste do agente, não a execução.
