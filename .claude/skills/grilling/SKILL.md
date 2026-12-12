---
name: grilling
description: Entrevista o usuário implacavelmente sobre um plano, decisão ou ideia (a Mob Elaboration do AI-DLC). Use no início de cada unidade de trabalho, antes de escrever requisitos, spec ou código, ou quando o usuário usar qualquer frase-gatilho de "grill".
---

Entreviste o usuário implacavelmente até chegar a um entendimento
compartilhado. Esta é a **Mob Elaboration** do AI-DLC (`docs/metodo.md`): a
IA propõe e pergunta, o humano decide.

Modele a conversa como uma **árvore de decisão**: toda decisão se ramifica
nas decisões que dependem dela.

## Antes do primeiro round

Leia o contexto que já existe, para não perguntar o que já foi decidido:

- a issue da unidade de trabalho no GitHub (objetivo e critérios de aceite)
  e as suas sub-issues;
- `docs/requisitos.md`, se já existir;
- `docs/adr/`: decisões aceitas valem até que um ADR novo as substitua;
- `specs/`: se o assunto altera ou estende algo que uma spec existente já
  descreve, avise o usuário logo e cite qual `specs/<unidade>/` parece ser.
  Isso muda o destino do resultado (uma emenda à spec, não uma spec nova),
  mas não muda a forma de perguntar.

## Rounds

Trabalhe a árvore em **rounds**. A **fronteira** é toda decisão cujos
pré-requisitos já estão resolvidos: as perguntas que dá para fazer *agora*
sem chutar respostas que ainda não foram dadas. Faça a fronteira inteira num
round só: numere cada pergunta e dê a sua resposta recomendada. Depois
espere as respostas do usuário antes do próximo round.

Formate um round assim:

```
❓ **P1** - **<título da pergunta>**: <corpo da pergunta, pode ter vários
parágrafos, incluindo várias opções>

➡️ <sua resposta recomendada e o porquê>

---

❓ **P2** - **<título da pergunta>**: <corpo da pergunta>

➡️ <sua resposta recomendada e o porquê>
```

A cada round, as respostas do usuário remodelam a árvore: decisões
resolvidas empurram a fronteira para fora e desbloqueiam as perguntas que
dependiam delas. Recalcule a fronteira e faça o próximo round. Uma pergunta
cuja resposta depende de outra ainda aberta neste round pertence a um round
*posterior*.

## Fatos são seu trabalho

Achar **fatos** é trabalho seu, nunca do usuário. Quando uma pergunta
precisa de um fato do ambiente (arquivo, código existente, convenção do
repositório, documentação do x402 ou da AWS), busque você mesmo, ou com um
sub-agente, em vez de perguntar. Não bloqueie por isso: só as perguntas que
dependem da busca esperam; faça o resto da fronteira agora.

Pergunte ao usuário apenas o que é **decisão**: regra de negócio, preço,
limite, escopo, prioridade, arquitetura, custódia da chave. Nunca invente
uma decisão de produto.

## Fim da sessão

A sessão termina quando a fronteira está vazia: todo ramo da árvore foi
visitado e nada ficou assumido em silêncio. Não aja em cima disso até o
usuário confirmar que chegaram a um entendimento compartilhado.

Então, faça um resumo curto das decisões tomadas e indique quais merecem um
ADR em `docs/adr/` (critério no `AGENTS.md`). Sugira rodar a skill
`to-spec` para transformar o que foi decidido em spec nova ou emenda a uma
spec existente. Não escreva esses arquivos aqui: esse é o trabalho do outro
skill.
