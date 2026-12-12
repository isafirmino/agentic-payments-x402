# 0004 — Exigir os checks na main, sem aprovação obrigatória no PR

Status: aceita

Data: 2026-12-12

## Contexto

O ruleset do workshop exige uma aprovação e a revisão do dono do código (CODEOWNERS) em todo PR, e dá aos admins um bypass para fazer merge sozinhos. Este repositório tem uma única pessoa, e o GitHub não permite aprovar o próprio PR. Com a regra do workshop, todo merge usaria o bypass.

A revisão acontece de outra forma: a skill `pr-review` roda antes de cada PR, e o humano aprova no chat antes de o agente de código fazer o merge.

## Decisão

O ruleset da `main` exige merge por PR, só squash, histórico linear, proibição de apagar ou reescrever a branch e todos os checks obrigatórios verdes, mas **não exige aprovação nem revisão do dono do código**. O `CODEOWNERS` continua existindo, para documentar quem responde por cada parte.

## Alternativas consideradas

- **Uma aprovação obrigatória com bypass de admin, como no workshop:** na prática, todo merge usaria o bypass, e a regra não descreveria o processo real.
- **Sem ruleset:** nada impediria um push direto na `main` sem os checks.

## Consequências

- Os checks automáticos são a barreira obrigatória; a revisão humana é garantida pelo processo (`docs/metodo.md`), não pelo GitHub.
- Se o projeto ganhar mais pessoas, a aprovação obrigatória volta e este ADR é substituído.
