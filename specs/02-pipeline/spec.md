# 02 — Pipeline de qualidade

Issue: #8

## Problema

Sem verificação automática, as regras do projeto (testes, segurança da infraestrutura, chave fora do código, segredos fora do Git) ficam só na intenção. Neste desafio, um erro de segurança pode expor a carteira, e o enunciado exige práticas de desenvolvimento com agentes e um PR com workflow.

## Solução

Todo PR passa pelos mesmos portões automáticos do workshop ("a pipeline é a arquitetura"), adaptados a um projeto com TypeScript e Python. O merge na `main` só acontece por PR com todos os checks obrigatórios verdes. O CI verifica; nunca faz deploy.

## Histórias

1. Como desenvolvedora, eu quero que formatação, lint, tipos, segredos e mensagem de commit sejam checados antes do commit, para corrigir problemas onde é mais barato.
2. Como desenvolvedora, eu quero que todo PR rode lint, tipos e testes com cobertura de cada pacote, para não fazer merge de código quebrado.
3. Como desenvolvedora, eu quero que o `cdk synth` com cdk-nag rode em todo PR, para barrar infraestrutura insegura antes do deploy manual.
4. Como desenvolvedora, eu quero que o Semgrep barre chave privada no código e log de dados de assinatura, para que a regra de custódia seja verificada, e não só prometida.
5. Como desenvolvedora, eu quero que segredos sejam detectados no commit, no PR e no push, para que nenhuma credencial chegue ao repositório.
6. Como desenvolvedora, eu quero que o título do PR siga Conventional Commits, para que o squash merge gere um histórico legível.
7. Como desenvolvedora, eu quero que as dependências sejam vigiadas, com atualizações agrupadas e correções de segurança imediatas.
8. Como desenvolvedora, eu quero que a própria CI seja verificada (actions fixadas por SHA, permissões mínimas, sem injeção), porque ela também é superfície de ataque.
9. Como desenvolvedora, eu quero que a `main` só aceite merge por PR com os checks verdes, para que nenhuma mudança pule os portões.
10. Como avaliadora, eu quero ver um PR com a pipeline verde, para confirmar que o workflow funciona.

## Critérios de aceite

- [x] pre-commit com: espaços e fim de arquivo, YAML e JSON válidos, conflitos de merge, arquivos grandes, chave privada, gitleaks, Conventional Commits, zizmor e as verificações locais de cada pacote existente.
- [x] Workflow `pr` com os jobs `quality`, `infra`, `semgrep`, `secrets`, `workflows` e `dependency-review`.
- [ ] `quality` roda formatação, lint, tipos e testes com cobertura mínima de 80% para cada pacote: Vitest nos pacotes TypeScript, pytest no pacote Python. _Pendente: pytest entra com o pacote `agent/` (Unidade 6, #38)._
- [x] `infra` roda `cdk synth` com cdk-nag `AwsSolutionsChecks`; achado não reconhecido reprova.
- [x] Semgrep com `p/default` e regras próprias para IAM no CDK, chave privada no código e log de dados de assinatura; severidade `ERROR` bloqueia.
- [x] gitleaks no histórico do PR.
- [x] zizmor nos workflows; actions fixadas por SHA e `permissions` mínimas em todo workflow.
- [x] `dependency-review` bloqueia dependência nova com vulnerabilidade `high` ou acima.
- [x] Workflow `pr-hygiene`: título em Conventional Commits (bloqueia) e rótulo de tamanho (só aviso).
- [ ] CodeQL (`javascript-typescript`, `python`, `actions`) em todo PR e semanalmente, sem bloquear o merge. _Pendente: `python` entra com o pacote `agent/` (Unidade 6, #38)._
- [ ] Dependabot para npm, pip e GitHub Actions, com agrupamento e cooldown. _Pendente: pip entra com o pacote `agent/` (Unidade 6, #38)._
- [x] Ruleset da `main` aplicado: merge só por PR, só squash, histórico linear, sem apagar nem reescrever, checks obrigatórios; sem aprovação obrigatória (ADR 0004).
- [x] Secret scanning, push protection e alertas e atualizações de segurança do Dependabot ligados.
- [x] Nenhum workflow faz deploy.
- [x] Um PR com todos os checks verdes registrado no README.

## Decisões de implementação

- **Linguagens e pacotes** ([ADR 0003](../../docs/adr/0003-usar-typescript-e-python-por-pacote.md)): um pacote por parte (`seller`, `buyer`, `api`, `frontend` e `infra` em TypeScript; `agent` em Python), cada um com as próprias dependências e o mesmo conjunto de scripts de verificação.
- **Matriz por pacote:** o job `quality` roda uma vez por pacote. Cada unidade que cria um pacote o acrescenta à matriz e ao Dependabot.
- **Ponto de partida:** a Unidade 2 cria o pacote `infra` mínimo (app CDK com cdk-nag e uma stack vazia), para que `quality` e `infra` tenham o que verificar desde o primeiro PR.
- **Nomes dos checks:** são os `context` exigidos pelo ruleset; renomear um job exige mudar os dois juntos.
- **Exceções:** sempre no código e com motivo: cdk-nag com `Validations.of(...).acknowledge` e ID granular; Semgrep com `nosemgrep` e justificativa; zizmor com `ignore` e justificativa.
- **Supply chain:** lockfiles commitados; `npm ci --ignore-scripts` na CI; `.npmrc` com versões exatas, sem scripts de instalação e idade mínima de publicação.
- **Merge:** só squash, com o título do PR como mensagem do commit e sem corpo; a branch é apagada após o merge.
- **Revisão e merge** ([ADR 0004](../../docs/adr/0004-exigir-checks-sem-aprovacao-obrigatoria.md)): o `pr-review` roda antes do PR; o merge é feito pelo agente de código depois da aprovação humana no chat.

## Decisões de teste

- Os próprios workflows são verificados pelo zizmor e pelo primeiro PR, que precisa ter todos os checks verdes.
- As regras próprias do Semgrep têm casos de teste (`semgrep --test`), com um exemplo que deve ser barrado e outro que deve passar.
- O pacote `infra` mínimo tem um teste que roda o cdk-nag na stack.
- O pre-commit é verificado manualmente: um commit com mensagem fora do padrão e um com uma chave falsa devem ser recusados.

## Fora de escopo

- Deploy pela CI, em qualquer forma (proibido pelo enunciado).
- Revisão automática por agente no PR.
- CodeQL como check obrigatório (fica para a Unidade 9).
- Teste de contrato A2A do workshop (o projeto não usa A2A).
