# Agentic Payments com x402 · Trilha Viagens

Um agente recebe um pedido de roteiro ("Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje"), decide se vale a pena **comprar informação** de três fornecedores pagos via [x402](https://docs.x402.org/introduction) e responde com o roteiro e o total gasto, sempre dentro de um teto de gasto controlado pelo backend.

> Os dados de atrações, sessões, vagas e trajetos são **fictícios**. Os pagamentos usam **USDC de teste** na **Base Sepolia**.

| Documento | Conteúdo |
|---|---|
| [`docs/requisitos.md`](docs/requisitos.md) | Trilha, KPI, cenários e critérios de aceite |
| [`docs/metodo.md`](docs/metodo.md) | Método de trabalho (AI-DLC) |
| [`docs/adr/`](docs/adr/) | Registro de decisões |
| [`AGENTS.md`](AGENTS.md) | Instruções para agentes de código |
| [GitHub Project](https://github.com/users/isafirmino/projects/3) | Andamento das unidades de trabalho e tasks |

## 1. Arquitetura

_A preencher na Unidade 9 ([#56](https://github.com/isafirmino/agentic-payments-x402/issues/56))._

## 2. Ambiente e AWS

### Pipeline de qualidade

Todo PR para a `main` passa pelos portões descritos em [`docs/pipeline.md`](docs/pipeline.md): formatação, lint, tipos, testes com cobertura ≥ 80%, `cdk synth` com cdk-nag, Semgrep, gitleaks, zizmor, revisão de dependências e título em Conventional Commits. O ruleset da `main` só aceita merge por PR com esses checks verdes. O CI nunca faz deploy.

PR com o workflow de qualidade verde: [#85](https://github.com/isafirmino/agentic-payments-x402/pull/85). Primeiro PR sob o ruleset: [#94](https://github.com/isafirmino/agentic-payments-x402/pull/94).

### A partir de um clone limpo

```bash
git clone https://github.com/isafirmino/agentic-payments-x402.git
cd agentic-payments-x402/infra
npm ci
npm run check
```

Requisitos: Node 24 (`.nvmrc`). Opcional: `uvx pre-commit install --install-hooks` na raiz para rodar as verificações antes de cada commit.

_Ainda a preencher na Unidade 9 ([#56](https://github.com/isafirmino/agentic-payments-x402/issues/56)):_

- Passos do deploy manual
- Como usar a aplicação com os serviços locais desligados
- Remoção dos recursos

## 3. Integração x402

_A preencher nas Unidades 3, 4 e 10 ([#16](https://github.com/isafirmino/agentic-payments-x402/issues/16), [#24](https://github.com/isafirmino/agentic-payments-x402/issues/24), [#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

| Rota | Preço (USDC de teste) | Informação vendida |
|---|---:|---|
| `GET /agenda/cotacoes` | 0,01 | Sessões e preços por data, atualização diária |
| `GET /bilheteria/cotacoes` | 0,03 | Preço final, horário e vagas no momento da consulta |
| `GET /mobilidade/tempo-de-trajeto` | 0,02 | Duração do deslocamento entre duas atrações |

- Ofertas `402` das três rotas
- Compra confirmada na Base Sepolia, com o dado entregue ao buyer

## 4. Teste de acesso

_A preencher na Unidade 10 ([#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

- Chamada à API do buyer sem token: `401`, sem tarefa criada e sem compra iniciada
- Mesma chamada com o token de uma conta convidada: tarefa em execução

## 5. Carteira e orçamento

_A preencher nas Unidades 4, 5 e 10 ([#24](https://github.com/isafirmino/agentic-payments-x402/issues/24), [#32](https://github.com/isafirmino/agentic-payments-x402/issues/32), [#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

- Forma de custódia e permissões de assinatura
- Onde o teto é configurado, fora do chat
- Uma compra autorizada e uma compra bloqueada

## 6. Cenários

_A preencher na Unidade 10 ([#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

| Cenário | Pedido | Teto | Resultado |
|---|---|---|---|
| Compra útil | | 0,05 | |
| Compra útil, condição alterada | | 0,05 | |
| Teto insuficiente | | 0,05 e 0,03 | |
| Dados gratuitos suficientes | | 0,05 | |

## 7. Viabilidade econômica

_A preencher na Unidade 11 ([#70](https://github.com/isafirmino/agentic-payments-x402/issues/70))._

- Fontes, região e hipóteses
- Custos do seller (liquidação, AWS, dados) e do buyer (consultas, inferência, custódia)
- Receita, custos, resultado e preço de equilíbrio em dois volumes mensais na Base Mainnet

## 8. KPI

_A preencher na Unidade 12 ([#75](https://github.com/isafirmino/agentic-payments-x402/issues/75))._

Percentual de roteiros que dão certo nos mesmos 20 casos simulados, comparando o agente com as estratégias "só agenda" e "sempre tudo" ([ADR 0002](docs/adr/0002-medir-kpi-contra-duas-estrategias-fixas.md)).
