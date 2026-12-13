# Plano técnico — Pipeline de qualidade

Base: o repositório do workshop ([gabrielmissio/Workshops-Agentic-Payments-2026-02](https://github.com/gabrielmissio/Workshops-Agentic-Payments-2026-02)), em especial `docs/pipeline.md`.

| Ordem | Task | O que muda |
|---|---|---|
| 1 | #9 Estrutura inicial | `.nvmrc` (Node 24), `.editorconfig`, `.gitignore` (inclui `.env*` exceto exemplos, `cdk.out`, `node_modules`, `.venv`, chaves) |
| 2 | #81 Esqueleto do `infra/` | `infra/package.json` com os scripts `format:check`, `lint`, `typecheck`, `test`, `synth` e `check`; `.npmrc`; app CDK com cdk-nag `AwsSolutionsChecks` como Aspect; stack vazia; teste do cdk-nag; ESLint, Prettier e Vitest configurados como no workshop |
| 3 | #10 Workflow de PR | `.github/workflows/pr.yml` do workshop, com `quality` em matriz por pacote (começa com `infra`) e espaço para o job Python |
| 4 | #11 Higiene do PR | `.github/workflows/pr-hygiene.yml`, com os escopos `seller`, `buyer`, `agent`, `api`, `frontend`, `infra`, `ci`, `deps` e `docs` |
| 5 | #12 CodeQL e Dependabot | `.github/workflows/codeql.yml` com `javascript-typescript` e `actions` (`python` entra junto com o pacote `agent/`, porque o CodeQL falha sem código da linguagem); `.github/dependabot.yml` com `infra` e `github-actions` (os demais pacotes entram quando forem criados) |
| 6 | #13 pre-commit e Semgrep | `.pre-commit-config.yaml` do workshop; `.semgrep/cdk-iam.yml` do workshop; `.semgrep/chave-privada.yml` e `.semgrep/log-assinatura.yml`, cada uma com arquivo de teste |
| 7 | #14 Ruleset e CODEOWNERS | `.github/rulesets/main.json` sem aprovação obrigatória; `scripts/apply-ruleset.sh` do workshop; `.github/CODEOWNERS`; aplicação do ruleset depois que o primeiro PR rodar os checks. As configurações de segurança do repositório já foram ligadas no grilling. |
| 8 | #15 Primeiro PR verde | Registro do PR no README (seção "Ambiente e AWS") e `docs/pipeline.md` adaptado do workshop |

As versões de actions, ferramentas e dependências seguem as do workshop, fixadas por SHA ou versão exata, atualizadas pelo Dependabot.

Como o ruleset só é aplicado na task #14, as tasks anteriores desta unidade já seguem o fluxo de branch e PR, mas sem bloqueio pelo GitHub.
