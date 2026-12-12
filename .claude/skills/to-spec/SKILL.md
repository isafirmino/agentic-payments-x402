---
name: to-spec
description: "Transforma a conversa atual (já grillada) na spec de uma unidade de trabalho: specs/<NN>-<slug>/spec.md e plan.md, com as tasks nas sub-issues do GitHub. Sem entrevista nova, só síntese do que já foi discutido. Invoque automaticamente assim que uma sessão de grilling terminar (fronteira vazia) e o usuário confirmar o entendimento compartilhado."
---

Este skill pega o entendimento já alcançado na conversa (depois do
`grilling`) e a exploração do código atual, e produz a spec de uma unidade
de trabalho. É a saída da fase Inception do AI-DLC (`docs/metodo.md`).

NÃO entreviste o usuário de novo aqui. Se algo ainda está em aberto, pare e
sugira rodar o `grilling` primeiro.

## Onde cada coisa fica

| O quê | Onde |
|---|---|
| Problema, solução, histórias, decisões, fora de escopo | `specs/<NN>-<slug>/spec.md` |
| Abordagem técnica | `specs/<NN>-<slug>/plan.md` |
| Tasks | Sub-issues da unidade no GitHub (não há `tasks.md`, para a lista não existir em dois lugares) |
| Decisões de arquitetura | ADR em `docs/adr/` |

`NN` é o número da unidade com dois dígitos (Unidade 3 → `03`); `slug` é
curto, em kebab-case. Exemplo: `specs/03-seller/`.

## Feature nova ou emenda?

Decida isso antes de tudo:

- **Spec nova:** a unidade ainda não tem spec. Siga o processo abaixo.
- **Emenda:** a conversa altera, corrige ou estende algo que um `spec.md`
  existente já descreve (o `grilling` deve ter sinalizado). Siga a seção
  "Emenda a spec existente".

Na dúvida, pergunte ao usuário.

## Processo (spec nova)

1. Leia a issue da unidade (objetivo, critérios de aceite e sub-issues),
   `docs/requisitos.md` e os ADRs aceitos. Se a spec contradiz um ADR
   aceito, isso é uma decisão nova e vira outro ADR; não ignore o antigo.
2. Explore o código o quanto for preciso para entender o estado atual.
3. Escreva `spec.md` e `plan.md` com os modelos abaixo.
4. Compare o `plan.md` com as sub-issues da unidade e proponha ao usuário
   as mudanças: tasks novas, tasks a ajustar ou a remover. Cada task deve
   caber em um PR.
5. Com a aprovação do usuário, aplique as mudanças nas sub-issues e
   preencha os campos da task nova no Project (Status, Fase, Unidade, Bolt).
6. Liste as decisões que precisam de ADR e proponha escrevê-los.

## Emenda a spec existente

Não crie pasta nova. No `specs/<NN>-<slug>/` existente:

1. Em `spec.md`, acrescente no final uma seção `## Emenda — <AAAA-MM-DD>`
   com o que muda e o porquê. Não reescreva o que já existia em silêncio:
   se uma decisão foi revertida, deixe isso explícito.
2. Atualize `plan.md` se a abordagem técnica mudar (ele reflete só o estado
   atual).
3. Proponha as mudanças nas sub-issues, como no passo 4 acima.

<modelo nome-do-arquivo="spec.md">

# <NN> — <nome da unidade>

Issue: #<número da unidade>

## Problema

O problema do ponto de vista de quem usa (viajante, buyer, seller).

## Solução

A solução do ponto de vista de quem usa, não a implementação técnica.

## Histórias

Lista numerada, no formato `Como <ator>, eu quero <funcionalidade>, para
que <benefício>`. Inclua o caminho feliz e os casos de erro relevantes
(teto insuficiente, oferta com rede ou destinatário errado, requisição sem
token) como histórias próprias.

## Critérios de aceite

Os critérios da issue da unidade, refinados e verificáveis. São o contrato
que a implementação segue e a régua que o `pr-review` usa.

## Decisões de implementação

Módulos afetados, contratos entre serviços, formato de dados, permissões.
Decisões, não código: sem caminho de arquivo nem trecho de código (isso
fica no `plan.md`).

## Decisões de teste

O que precisa ter teste e em que nível (unitário na regra de negócio,
integração no contrato entre serviços), e o que fica como verificação
manual documentada.

## Fora de escopo

O que esta unidade explicitamente não resolve.

</modelo>

<modelo nome-do-arquivo="plan.md">

# Plano técnico — <nome da unidade>

Arquivos e módulos a criar ou mudar, na ordem em que fazem sentido. Cite os
arquivos existentes que devem ser reaproveitados, com o caminho, e a task
(sub-issue) que cobre cada parte. É um guia de implementação, não um
contrato: pode ficar desatualizado (o contrato é o `spec.md`).

</modelo>
