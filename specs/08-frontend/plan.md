# Plano técnico — Frontend

Guia de implementação; o contrato é o [`spec.md`](spec.md).

| Ordem | Task                                       | O que muda                                                                                                                                                                                                                                                                                                                                                                                         |
| ----- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | #51 Login obrigatório com Cognito          | Esqueleto do pacote `frontend/` (React, Vite em `localhost:5173` com `strictPort`, Prettier, ESLint, TypeScript, Vitest + Testing Library + jsdom, `.npmrc`, `.env.example`), entrada no CI (`pr.yml` com `quality-node` + build), Dependabot e `.pre-commit-config.yaml`. Fluxo OAuth2 + PKCE (`src/autenticacao/`), tela de entrada da **Astra Companhia Aérea** e botão **Sair** via `/logout`. |
| 2     | #52 Tela de pedido e resposta              | Área **Minhas Viagens** da Astra (`src/componentes/CartaoViagem.tsx`), cliente tipado da API (`src/api/cliente.ts` com Zod, `bigint` e prazo de 6 min), formatador seguro (`src/componentes/TextoSeguro.tsx`) e chat (`src/componentes/Chat.tsx`) com sugestões clicáveis, criação da tarefa na 1ª mensagem, estado de espera, `401` e **Nova conversa**.                                          |
| 3     | #53 Opções avançadas: teto da tarefa       | Parser/validador e formatador de USDC em `bigint` (`src/dominio/teto.ts`), seção recolhida **Opções avançadas** (`src/componentes/OpcoesAvancadas.tsx`) disponível antes da 1ª mensagem, travamento após criação da tarefa e integração no `App.tsx`.                                                                                                                                              |
| 4     | #54 Exibir compras, decisões e total gasto | Painel **Orçamento e consultas x402** (`src/componentes/PainelOrcamento.tsx`): barra e totais (`teto`, `gastoConfirmado`, `reservado`, `disponivel`), lista de compras com tradução de rotas/estados, link validado para a Base Sepolia (`^0x[0-9a-f]{64}$`), avisos da API e botão **Atualizar resumo**.                                                                                          |
| 5     | #55 Testes do frontend                     | Suíte de integração do fluxo principal contra todos os exemplos de `contrato/api.json` (`test/contrato.test.ts` e `test/fluxo.test.tsx`), `frontend/README.md` e roteiro de evidência manual em `docs/evidencias/unidade-8.md`.                                                                                                                                                                    |

## Reaproveitar (contrato e comportamento, não código)

- `contrato/api.json`: referência de todos os payloads e status da API, verificado diretamente nos testes do `frontend/` (ADR 0003).
- `infra/lib/acesso.ts`: URLs de retorno (`http://localhost:5173/entrar`) e saída (`http://localhost:5173/`) já configuradas no Cognito. Removidas pelo [ADR 0023](../../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md).
- `api/src/cli/cliente.ts`, `api/src/cli/login.ts` e `api/src/cli/format-resumo.ts`: referência de comportamento para classificação de erros (`nao_autenticado`, `recusado`, `incerto`, `agente`), prazo de 6 minutos, PKCE S256 e validação do hash da transação.

## Cuidados

- `frontend/` não importa arquivos de `buyer/` nem de `api/` (ADR 0003).
- `vite.config.ts` fixa `server.port = 5173` e `server.strictPort = true` para coincidir com o callback registrado no Cognito.
- `crypto.subtle` no navegador exige contexto seguro (`localhost` e `https://` são seguros); nos testes em Node/jsdom, `globalThis.crypto.subtle` já está disponível no Node 24.
- Nunca gravar `access_token` em `localStorage`, `sessionStorage`, cookie ou log. Remover `state` e `code_verifier` do `sessionStorage` no primeiro momento ao processar `/entrar` (mesmo em caso de erro) e limpar a barra de endereço com `history.replaceState` para não deixar `?code=...` no histórico do navegador.
- Bloquear reenvio enquanto uma mensagem estiver em andamento; em erro incerto, nunca reenviar `POST`, apenas atualizar o resumo com `GET /tarefas/{id}`.
- Garantir `npm ci --ignore-scripts` no CI (esbuild/vite podem ter binários opcionais instalados por plataforma no lockfile — verificar no CI e localmente com `npm ci --ignore-scripts`).
