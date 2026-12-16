# Pipeline de qualidade

Base: o workshop [*"Boas práticas de desenvolvimento em 2026: a pipeline é a arquitetura"*](https://github.com/gabrielmissio/Workshops-Agentic-Payments-2026-02/blob/main/docs/pipeline.md), adaptado a este projeto. Decisões em [`specs/02-pipeline/spec.md`](../specs/02-pipeline/spec.md), [ADR 0003](adr/0003-usar-typescript-e-python-por-pacote.md) e [ADR 0004](adr/0004-exigir-checks-sem-aprovacao-obrigatoria.md).

O CI **verifica**; nunca faz deploy. O deploy é manual, pelo terminal.

## Camadas

| Camada | O que garante | Onde está |
|---|---|---|
| 1 · Local | Formatação, lint, tipos, segredos e mensagem de commit antes do push | [`.pre-commit-config.yaml`](../.pre-commit-config.yaml) |
| 2 · Portão do PR | Formatação, lint, tipos, testes com cobertura ≥ 80%, synth | [`pr.yml`](../.github/workflows/pr.yml): `quality` e `infra` |
| 2 · Título do PR | Conventional Commits com os escopos do projeto | [`pr-hygiene.yml`](../.github/workflows/pr-hygiene.yml): `pr-title` |
| 2 · Tamanho do PR | Label `size/*`, só aviso | [`pr-hygiene.yml`](../.github/workflows/pr-hygiene.yml): `pr-size` |
| 2 · Regras de merge | Só por PR, só squash, histórico linear, checks obrigatórios | [`rulesets/main.json`](../.github/rulesets/main.json), [`CODEOWNERS`](../.github/CODEOWNERS) |
| 3A · Dependências | PRs agrupados, cooldown, correções de segurança imediatas | [`dependabot.yml`](../.github/dependabot.yml), [`infra/.npmrc`](../infra/.npmrc), `dependency-review` |
| 3B · cdk-nag | Segurança da infra no synth | [`infra/bin/app.ts`](../infra/bin/app.ts), [`infra/test/nag.test.ts`](../infra/test/nag.test.ts) |
| 3C · SAST | Semgrep com regras próprias; CodeQL | `semgrep`, [`.semgrep/`](../.semgrep/), [`codeql.yml`](../.github/workflows/codeql.yml) |
| 3C · Segredos | gitleaks local e no CI; push protection no GitHub | pre-commit `gitleaks`, `secrets` |
| CI como superfície de ataque | Actions por SHA, permissões mínimas, sem injeção | `workflows` (zizmor) |
| 4 · Revisão | `pr-review` com agentes revisores antes do PR; aprovação humana no chat | [`.claude/skills/pr-review/`](../.claude/skills/pr-review/SKILL.md), [`.claude/agents/`](../.claude/agents/) |

## Checks

Os nomes são os `context` exigidos pelo ruleset. Renomear um job exige mudar os dois juntos.

| Check | Ferramenta | Obrigatório? |
|---|---|---|
| `quality` | Agregador: passa só se todos os `quality-node (<pacote>)` passarem | Sim |
| `quality-node (<pacote>)` | Prettier · ESLint (`strictTypeChecked`) · `tsc --noEmit` · Vitest com cobertura ≥ 80% | Pelo `quality` |
| `infra` | `cdk synth` com cdk-nag `AwsSolutionsChecks` | Sim |
| `semgrep` | Teste das regras próprias + `p/default` + `.semgrep/`; bloqueia só `ERROR` | Sim |
| `secrets` | gitleaks no histórico | Sim |
| `workflows` | zizmor | Sim |
| `dependency-review` | Dependência nova com vulnerabilidade `high` ou acima | Sim |
| `pr-title` | Conventional Commits | Sim |
| `pr-size` | Label de tamanho | Não, só aviso |
| `codeql (...)` | CodeQL `security-extended` | Não (Unidade 9) |

Pacote novo entra na matriz de `quality-node` e no Dependabot; o ruleset não muda. O job Python e o `python` no CodeQL entram com o pacote `agent/`.

## Regras Semgrep próprias

Todas com severidade `ERROR` e com arquivo de teste ao lado (`ruleid:` deve casar, `ok:` não). O CI testa cada par antes da varredura.

| Regra | Barra |
|---|---|
| [`cdk-iam.yml`](../.semgrep/cdk-iam.yml) | `PolicyStatement` com curinga em `resources` ou `actions` |
| [`chave-privada.yml`](../.semgrep/chave-privada.yml) | Chave ou mnemônico lido de variável de ambiente (TS e Python); conta viem local (`privateKeyToAccount` e afins) |
| [`log-assinatura.yml`](../.semgrep/log-assinatura.yml) | Log ou `print` com assinatura, payload de pagamento ou chave |

Para testar localmente, par a par:

```bash
uvx --from semgrep==1.187.0 semgrep --test --config .semgrep/chave-privada.yml .semgrep/chave-privada.ts
```

## Exceções: sempre no código, sempre com motivo

- **cdk-nag** (v3): `Validations.of(construct).acknowledge({ id: 'AwsSolutions-IAM5[Resource::...]', reason })`, com o ID granular.
- **Semgrep**: `// nosemgrep: <rule-id>` na linha, com o motivo no PR. O achado suprimido sai do SARIF antes do envio e não abre alerta no GitHub.
- **zizmor**: `# zizmor: ignore[<audit>] <motivo>`.
- **Dependabot**: majors bloqueados em `ignore`, com o motivo ao lado.

## Supply chain

- Lockfile versionado; `npm ci --ignore-scripts` no CI.
- [`infra/.npmrc`](../infra/.npmrc): versões exatas, sem scripts de instalação e `min-release-age=7` (não resolve versões publicadas há menos de 7 dias).
- Dependabot semanal: CDK e cdk-nag num grupo só; minor e patch agrupados; cooldown de 7 dias (14 para major). Correções de segurança não esperam.
- Actions fixadas por SHA, com a tag em comentário; imagem do Semgrep fixada por digest.

## Uso local

```bash
uvx pre-commit install --install-hooks
cd infra && npm ci && npm run check
```

`npm run check` roda formatação, lint, tipos, testes e synth, na mesma ordem do CI.

## Configuração do GitHub

Já aplicada neste repositório:

- **Ruleset**: `./scripts/apply-ruleset.sh` cria ou atualiza o ruleset `main` a partir do JSON (precisa de admin). Mudança no ruleset passa por PR e é reaplicada pelo script.
- **Code security**: Dependabot alerts e security updates, secret scanning e push protection.
- **Pull requests**: só squash (o título do PR vira a mensagem do commit) e branch apagada após o merge.

## Diferenças em relação ao workshop

| Ponto | Workshop | Aqui | Motivo |
|---|---|---|---|
| Aprovação | 1 aprovação e code owner | Nenhuma obrigatória | O GitHub não deixa aprovar o próprio PR ([ADR 0004](adr/0004-exigir-checks-sem-aprovacao-obrigatoria.md)) |
| Bypass | Admin via PR | Nenhum | Todos os checks valem para todos |
| `quality` | Um job | Matriz por pacote + agregador | Vários pacotes sem mexer no ruleset ([ADR 0003](adr/0003-usar-typescript-e-python-por-pacote.md)) |
| Gatilho do `pr-hygiene` | `pull_request_target` | `pull_request` | O GitHub restringe `pull_request_target` em repositórios públicos; sem forks, `pull_request` basta e é mais seguro |
| Teste das regras Semgrep | `semgrep --test .semgrep/` | Par a par, no CI | O modo diretório não encontra os testes ("No unit tests found") e passa vazio |
| Regras Semgrep | `cdk-iam` | + `chave-privada` e `log-assinatura` | Chave só no KMS; dados de assinatura fora de log |
| `min-release-age` | 3 dias | 7 dias | Achado do próprio `p/default`; igual ao cooldown do Dependabot |
| Revisão | Humana | `pr-review` com agentes revisores + aprovação humana | Método do projeto ([`docs/metodo.md`](metodo.md)) |

## Evidências

- [#85](https://github.com/isafirmino/agentic-payments-x402/pull/85): primeiro PR com o workflow `pr` rodando e todos os checks verdes.
- [#90](https://github.com/isafirmino/agentic-payments-x402/pull/90): primeiro PR com `pr-title` e `pr-size` rodando.
- [#94](https://github.com/isafirmino/agentic-payments-x402/pull/94): primeiro PR sob o ruleset; ficou `BLOCKED` até os checks passarem e `CLEAN` depois.
