# Método de trabalho

Este projeto é desenvolvido com um agente de código (Claude Code), seguindo o **AI-DLC**, o AI-Driven Development Life Cycle da AWS. A escolha do que construir antes de codar se inspira no **AI-PDLC**, o AI-Driven Product Development Lifecycle.

O princípio central dos dois métodos é: **a IA conduz o trabalho, o humano decide.**

## 1. O ciclo de cada atividade

Toda atividade, de um requisito a uma linha de infraestrutura, passa pelo mesmo ciclo:

```mermaid
flowchart LR
    A[Plano] --> B[Perguntas]
    B --> C{Aprovação humana}
    C -- ajustes --> A
    C -- aprovado --> D[Implementação]
    D --> E[Testes]
    E --> F[PR com a pipeline verde]
    F --> G{Revisão humana}
    G -- ajustes --> D
    G -- merge --> H[Done]
```

1. **Plano:** o agente diz o que vai fazer, em quais arquivos e por quê.
2. **Perguntas:** o agente pergunta o que não está claro, em vez de supor.
3. **Aprovação:** o humano aprova, ajusta ou recusa. Decisões de negócio e de arquitetura são sempre do humano.
4. **Implementação:** um arquivo por vez, com testes.
5. **PR:** a pipeline de qualidade precisa estar verde antes do merge.

## 2. Fases

| Fase | O que acontece | O que produz |
|---|---|---|
| **Inception** | O enunciado vira requisitos verificáveis: trilha, KPI, cenários, critérios de aceite e unidades de trabalho | `docs/requisitos.md`, `docs/adr/`, `AGENTS.md` |
| **Construction** | Cada unidade é construída com base no contexto validado: código, testes e infraestrutura como código | `specs/`, código, testes, PRs |
| **Operations** | Deploy manual, evidências e entrega | Aplicação na AWS, README com evidências, viabilidade, apresentação |

Cada fase deixa contexto para a próxima. Nada é construído sem critério de aceite definido antes.

### Como cada etapa é executada

O AI-DLC é aplicado com instruções e fluxos dentro da própria ferramenta de IA (no artigo da AWS, as *rules* do Amazon Q e os *workflows* do Kiro). Neste projeto, o equivalente são o `AGENTS.md` e as skills do Claude Code em `.claude/skills/`:

| Etapa do AI-DLC | Como é executada |
|---|---|
| **Mob Elaboration** (Inception) | Skill `grilling` (atalho `grill-me`): entrevista em rodadas, cada pergunta com uma resposta recomendada, até não sobrar decisão assumida em silêncio. Roda no início de cada unidade de trabalho. |
| **Requisitos da unidade** (Inception) | Skill `to-spec`: transforma a entrevista em `specs/<unidade>/spec.md` (problema, solução, histórias, decisões, fora de escopo) e `plan.md` (abordagem técnica). As tasks ficam nas sub-issues da unidade. |
| **Mob Construction** (Construction) | Ciclo da seção 1, um arquivo por vez. Decisões relevantes viram ADR em `docs/adr/`. |
| **Qualidade** (Construction) | Skill `pr-review` antes de abrir o PR, em quatro frentes: convenções, arquitetura (agente `revisor-arquitetura`), correção e segurança (agente `revisor-codigo`) e fidelidade à spec. Os agentes rodam em paralelo com contexto limpo. Depois, a pipeline do PR. |
| **Operations** | Deploy manual com CDK, sempre autorizado pelo humano |

## 3. Organização do trabalho

| Termo | O que é | No GitHub |
|---|---|---|
| **Unidade de trabalho** | Parte do sistema que pode ser construída e entregue de forma independente. Substitui o "épico". | Issue com a label `unidade-de-trabalho`, com objetivo e critérios de aceite |
| **Task** | Passo concreto de uma unidade, entregue em um PR | Sub-issue da unidade, com a label `task` |
| **Bolt** | Ciclo curto de trabalho, de horas a poucos dias. Substitui o "sprint". | Campo `Bolt` no Project |
| **Fase** | Inception, Construction ou Operations | Campo `Fase` no Project e label `fase: ...` |

### Unidades e bolts

| Bolt | Unidades |
|---|---|
| 1 | #1 Especificação e método · #8 Pipeline de qualidade |
| 2 | #16 Seller x402 |
| 3 | #24 Carteira e custódia · #32 Orçamento por tarefa |
| 4 | #38 Agente buyer · #45 API e acesso |
| 5 | #50 Frontend · #56 Infraestrutura e deploy manual |
| 6 | #62 Evidências · #70 Viabilidade econômica · #75 KPI e apresentação |

O acompanhamento fica no [GitHub Project](https://github.com/users/isafirmino/projects/3).

## 4. Fluxo de uma task

| Etapa | Status no Project | Ação |
|---|---|---|
| Ainda não começou | `Todo` | |
| Plano aprovado | `In Progress` | Branch criada a partir da `main` |
| PR aberto | `In Review` | Pipeline rodando; revisão humana |
| Merge | `Done` | A issue fecha sozinha pelo `Closes #N` |

### Convenções

- **Branch:** `<tipo>/<numero-da-issue>-<descricao-curta>`. Exemplo: `feat/18-rota-agenda`.
- **Commits e título do PR:** [Conventional Commits](https://www.conventionalcommits.org/). Exemplos: `feat(seller): rota de agenda`, `docs: método de trabalho`, `ci: workflow de PR`.
- **Corpo do PR:** segue `.github/pull_request_template.md`: o que mudou, como foi testado, link da spec e `Closes #N`.
- **Um PR por task.** Uma unidade fecha quando todas as suas tasks e critérios de aceite estiverem concluídos.

### Pronto quando

Uma task só vai para `Done` quando:

- o plano foi aprovado antes da implementação;
- o código está implementado e testado;
- o PR passou na pipeline e teve merge na `main`;
- a documentação foi atualizada (README ou `docs/`).

## 5. Portões de aprovação humana

| Portão | O que o humano decide |
|---|---|
| Requisitos | Trilha, KPI, cenários e critérios de aceite |
| Plano de cada task | O que será feito e em quais arquivos |
| Spec da unidade | `spec.md` e `plan.md` gerados pelo `to-spec`, antes da primeira task |
| Decisões de arquitetura | Serviços, custódia da chave, modelo de dados; registradas como ADR em `docs/adr/` |
| Merge | Revisão do PR com a pipeline verde |
| Comandos externos | Todo comando `git`, AWS ou de publicação é executado ou autorizado pelo humano |

## 6. Onde fica o contexto

O agente não guarda memória entre sessões. Por isso, todo o contexto fica no repositório, e qualquer sessão nova continua de onde a anterior parou.

| Arquivo | Conteúdo |
|---|---|
| `AGENTS.md` | Regras do projeto para qualquer agente de código: segurança, estilo, testes e fluxo de trabalho |
| `CLAUDE.md` | Aponta para o `AGENTS.md` |
| `.claude/skills/` | Skills `grilling`, `grill-me`, `to-spec` e `pr-review` |
| `.claude/agents/` | Agentes revisores `revisor-arquitetura` e `revisor-codigo`, chamados pelo `pr-review` |
| `docs/metodo.md` | Este documento |
| `docs/requisitos.md` | Trilha, KPI, cenários e critérios de aceite |
| `docs/adr/` | Um ADR por decisão: contexto, decisão, alternativas e consequências |
| `specs/<unidade>/` | `spec.md` e `plan.md` de cada unidade de trabalho |
| Issues e Project | Plano e andamento de cada unidade e task |

## 7. Regras de segurança do processo

- A chave privada da carteira nunca aparece em variáveis de ambiente em texto claro, arquivos, Git, prompts ou logs.
- O agente de código não lê arquivos de segredo, como `.env`.
- O deploy é **manual**, pelo terminal. O CI roda apenas lint, testes e build; deploy por CI/CD é proibido, inclusive por botão ou aprovação manual.

## Referências

- [AI-Driven Development Life Cycle: Reimagining Software Engineering](https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle/) (AWS, 2025)
- [Accelerating product development with AI-driven lifecycle management (AI-PDLC) in AWS Quick](https://aws.amazon.com/blogs/machine-learning/accelerating-product-development-with-ai-driven-lifecycle-management-ai-pdlc-in-aws-quick/) (AWS, 2026)
- [Workshop: a pipeline é a arquitetura](https://github.com/gabrielmissio/Workshops-Agentic-Payments-2026-02)
