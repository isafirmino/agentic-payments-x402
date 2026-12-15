# 0018 — Construir o frontend com React, Vite e token em memória

Status: substituída em parte por ADR-0023

Data: 2026-12-15

## Contexto

A Unidade 8 cria a interface web do projeto (`frontend/`), em TypeScript (ADR 0003). O Cognito já está configurado com cliente público, PKCE e retorno em `http://localhost:5173/entrar` (ADR 0016, `infra/lib/acesso.ts`), e a API aceita apenas `Authorization: Bearer` (ADR 0015). A interface precisa rodar localmente agora, gerar build estático para publicação na Unidade 9, exibir respostas do agente com dados não confiáveis vindos do seller e manter a superfície de ataque mínima.

## Decisão

- Usar **React + Vite + CSS próprio** no pacote `frontend/`, gerando SPA estática e fixando a porta local em `5173` (`strictPort: true`).
- Manter o **`access_token` apenas em memória** na aplicação e descartar o `refresh_token`, igual à CLI da Unidade 7. Apenas `state` e `code_verifier` do PKCE passam pelo `sessionStorage` durante o redirecionamento ao Cognito e são apagados imediatamente no retorno em `/entrar`.
- Formatar as respostas do agente com um **formatador próprio mínimo** (parágrafos, listas e `**negrito**` em elementos React puros), sem `dangerouslySetInnerHTML`, sem interpretar HTML bruto, sem links clicáveis oriundos do texto do agente e sem dependência externa de Markdown.

## Alternativas consideradas

- **Next.js:** adiciona roteamento e camada de servidor (SSR) desnecessários para um cliente puro da API, dificulta a hospedagem estática na Unidade 9 e usa outra porta padrão.
- **TypeScript puro sem framework:** menos dependências, mas mais código manual de sincronização de DOM para chat, painel de compras, estados de erro e testes de interface.
- **Tailwind CSS:** exige plugins e configuração extra no build para um conjunto pequeno de telas.
- **Guardar `access_token` ou `refresh_token` em `localStorage`/`sessionStorage`:** sobrevive a recarregamentos de página, mas amplia o impacto de qualquer XSS e diverge do modelo adotado na CLI.
- **Usar `react-markdown`:** mais uma árvore de dependências na supply chain apenas para exibir negrito e listas, exigindo configuração cuidadosa para bloquear links e HTML.

## Consequências

- Recarregar a página (F5) ou passar de 1 hora de sessão exige novo login no Cognito; em `401`, o histórico e o resumo permanecem visíveis até o usuário clicar para entrar novamente.
- O build (`dist/`) é totalmente estático e desacoplado de servidor Node, facilitando a escolha do serviço de hospedagem na Unidade 9 conforme as permissões da conta AWS.
- Nenhuma dependência externa de Markdown ou CSS entra na supply chain, e o teste do formatador garante que tags HTML e links do seller sejam sempre renderizados como texto literal.
