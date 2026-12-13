# Plano técnico — Seller x402

Pacote novo `seller/` em TypeScript ([ADR 0003](../../docs/adr/0003-usar-typescript-e-python-por-pacote.md)). A configuração de ferramentas (`package.json` com os scripts `format:check`, `lint`, `typecheck`, `test` e `check`; `.npmrc`; ESLint; Prettier; `tsconfig`; Vitest com cobertura ≥ 80%) é copiada de `infra/`, sem os scripts de CDK.

Dependências previstas: `hono`, `@hono/node-server`, `@hono/aws-lambda` (o adaptador embutido `hono/aws-lambda` está obsoleto e sai no Hono v5), `@x402/hono`, `@x402/core`, `@x402/evm`, `@x402/extensions` (2.33.0), `viem` (checksum EIP-55 do `SELLER_PAY_TO`, já trazido pelo `@x402/evm`) e `zod` (validação de parâmetros e de configuração), todas em versão exata.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #23 Esqueleto do pacote `seller/` | Configuração de ferramentas; `src/app.ts` com `createApp(dependencias)`; `src/server.ts` (`npm run dev`, porta 3000) e `src/lambda.ts` (`handle` de `@hono/aws-lambda`); `src/config.ts` com `loadConfig` validando `SELLER_PAY_TO` e `FACILITATOR_URL`; `src/log.ts` com o log JSON por requisição; `GET /saude`; `seller` na matriz do `quality-node` em `.github/workflows/pr.yml` e em `.github/dependabot.yml` |
| 2 | #17 Dados fictícios | `src/dados/tipos.ts`; `src/dados/lugares.ts` (8 atrações em 5 tipos com sessões, vagas, preço base e ajuste; 3 pontos de partida; registro único `LUGARES`, `findLugar` e `findAtracao`); `src/dados/grade.ts` (`listSessoesDoDia`, `getPrecoBaseCentavos`); `src/dados/trajetos.ts` (tabela por zona e meio); `src/dados/calendario.ts` com `listDatasCobertas(agora)` no fuso `America/Sao_Paulo`; teste do caso do enunciado |
| 3 | #22 Catálogo gratuito | `src/rotas/catalogo.ts`: ofertas (rota, preço, atualização, cobertura, parâmetros, rede, ativo) e lugares; preços e rede lidos da mesma constante usada pelo x402 (`src/ofertas.ts`) |
| 4 | #18 Agenda | `src/rotas/agenda.ts`; `src/parametros.ts` com os schemas zod das três rotas, fonte única da validação e do JSON Schema publicado no catálogo; preço base; sem vagas |
| 5 | #19 Bilheteria | `src/rotas/bilheteria.ts`; `src/preco.ts` com `calculatePrecoFinal`; filtro por `pessoas`; sempre hoje |
| 6 | #20 Mobilidade | `src/rotas/mobilidade.ts`; `src/trajeto.ts` com `calculateDuracao` e o acréscimo de pico |
| 7 | #21 Proteção x402 | `src/x402.ts` monta `paymentMiddleware` com `x402ResourceServer`, `HTTPFacilitatorClient` e `ExactEvmScheme` para `eip155:84532`, a partir de `src/ofertas.ts`, com `declareDiscoveryExtension` por rota; validação registrada antes do middleware; testes de integração com facilitador simulado; hash da transação no log; README seção 3 (rotas, `402` decodificado via `curl` local) |

As rotas 4 a 6 entram sem cobrança e passam a ser protegidas na task 7. Nada é implantado nesta unidade, então não há rota paga exposta sem proteção.

Nos testes, "hoje" e o facilitador são injetados por `createApp(dependencias)`: nenhum teste depende do relógio nem da rede.
