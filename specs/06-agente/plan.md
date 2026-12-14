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
| 1 | #123 Pacote `agent/` e pipeline Python | `agent/pyproject.toml` com uv, ruff, mypy e pytest; `agent/uv.lock`. Jobs de Python no `.github/workflows/pr.yml`, CodeQL de Python e Dependabot de pip. README do pacote. |
| 2 | #124 Serviço HTTP do buyer e criação da tarefa | `buyer/src/servico.ts`: `POST /tarefas/{tarefaId}/compras` e `GET /tarefas/{tarefaId}`, só em `127.0.0.1`, com o cliente pagador da Unidade 5 por compra.<br>`buyer/src/scripts/serve-compras.ts` (`npm run servico`) e `buyer/src/scripts/create-tarefa.ts` (`npm run criar-tarefa -- <teto>`).<br>`contrato/` na raiz, com exemplos de pedido e resposta em JSON, verificados no vitest. |
| 3 | #39 Ferramenta de consulta ao catálogo gratuito | `agent/agente/catalogo.py`: `consultar_catalogo`, com `GET /catalogo` no seller e validação por esquema. |
| 4 | #40 Ferramentas de compra das três rotas | `agent/agente/buyer.py`: cliente HTTP do contrato, verificado contra os exemplos de `contrato/`.<br>`agent/agente/ferramentas.py`: `comprar_agenda`, `comprar_bilheteria` e `comprar_trajeto`, com o id da tarefa vindo do `invocation_state`, dado validado por esquema por rota, recusa tipada e cache por conversa. |
| 5 | #41 Prompt de decisão | `agent/agente/prompt.py`: os critérios do ADR 0014, a regra de dado do fornecedor e o comportamento quando o teto bloqueia. |
| 6 | #42 Chat no terminal e resumo de compras | `agent/agente/conversa.py` e `uv run conversar --tarefa <id>`: streaming, histórico em memória e resumo do `GET /tarefas/{tarefaId}` anexado a cada turno. |
| 7 | #43 Testes do agente com modelo falso | Os quatro cenários da seção 8 de `docs/requisitos.md` como conversas roteirizadas, com buyer e seller falsos. Roteiro da ponta a ponta manual em `docs/evidencias/unidade-6.md`. |
| 8 | #44 Container do agente para o AgentCore | `agent/Dockerfile` e `agent/agente/main.py` com `BedrockAgentCoreApp`, testados localmente. O deploy fica para a Unidade 9. |
