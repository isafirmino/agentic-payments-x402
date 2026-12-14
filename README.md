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

_Seller pronto na Unidade 3 ([#16](https://github.com/isafirmino/agentic-payments-x402/issues/16)); compra real assinada pelo KMS na Unidade 4 ([#24](https://github.com/isafirmino/agentic-payments-x402/issues/24)) e evidência final na Unidade 10 ([#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

| Rota | Preço (USDC de teste) | Informação vendida |
|---|---:|---|
| `GET /agenda/cotacoes` | 0,01 | Sessões e preço base por data, atualização diária, sem vagas |
| `GET /bilheteria/cotacoes` | 0,03 | Preço final, horário e vagas das sessões de hoje, no momento da consulta |
| `GET /mobilidade/tempo-de-trajeto` | 0,02 | Duração e hora de chegada entre dois lugares, com acréscimo no pico |
| `GET /catalogo` | grátis | O que cada rota vende, por quanto, com que atualização e cobertura, e os lugares |

O seller ([`seller/`](seller/README.md)) usa x402 v2 com `@x402/hono` 2.33: scheme `exact`, rede `eip155:84532` (Base Sepolia), USDC de teste e facilitador `https://x402.org/facilitator`. O pedido passa por **validação → x402 → rota**: pedido inválido recebe `400`/`404` sem `402` e sem cobrança, e o pagamento só é liquidado quando a rota responde com sucesso.

**Oferta `402` real**, com o seller local apontado para o facilitador público (verificação manual da Unidade 3):

```bash
SELLER_PAY_TO=0x1111111111111111111111111111111111111111 npm --prefix seller run dev
curl -si 'localhost:3000/mobilidade/tempo-de-trajeto?origem=museu-historico&destino=barco-baia&saida=14:00' \
  | grep -i '^payment-required' | cut -d' ' -f2 | tr -d '\r' | base64 -d | jq '{x402Version, accepts}'
```

```json
{
  "x402Version": 2,
  "accepts": [
    {
      "scheme": "exact",
      "network": "eip155:84532",
      "amount": "20000",
      "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      "payTo": "0x1111111111111111111111111111111111111111",
      "maxTimeoutSeconds": 300,
      "extra": { "name": "USDC", "version": "2" }
    }
  ]
}
```

`amount` está em unidades de 6 casas (20000 = 0,02 USDC). A resposta também traz a extensão `bazaar` com o JSON Schema dos parâmetros, o mesmo publicado em `/catalogo`. O endereço acima é fictício; o real (`SELLER_PAY_TO`, [ADR 0007](docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)) entra na Unidade 4.

- [x] Ofertas `402` das três rotas
- [ ] Compra confirmada na Base Sepolia, com o dado entregue ao buyer (Unidade 4)

## 4. Teste de acesso

_A preencher na Unidade 10 ([#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

- Chamada à API do buyer sem token: `401`, sem tarefa criada e sem compra iniciada
- Mesma chamada com o token de uma conta convidada: tarefa em execução

## 5. Carteira e orçamento

_A preencher nas Unidades 4, 5 e 10 ([#24](https://github.com/isafirmino/agentic-payments-x402/issues/24), [#32](https://github.com/isafirmino/agentic-payments-x402/issues/32), [#62](https://github.com/isafirmino/agentic-payments-x402/issues/62))._

- Forma de custódia e permissões de assinatura
- Onde o teto é configurado, fora do chat
- Uma compra autorizada e uma compra bloqueada

**Primeira compra autorizada (Unidade 4):** em 13/12/2026, o buyer pagou 0,01 USDC pela agenda na Base Sepolia, assinando pela chave do KMS com a role `AgenticPayments-Pagamento`. A evidência traz o `402`, o pagamento com a assinatura truncada, a [transação no Basescan](https://sepolia.basescan.org/tx/0xc6927cc938167ac0fa8aa22954923f38706b39d8ab8f4c75fa218a08e14dc48a), o dado entregue e o evento `Sign` no CloudTrail: [`docs/evidencias/unidade-4.md`](docs/evidencias/unidade-4.md).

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
