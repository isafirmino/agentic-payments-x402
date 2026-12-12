---
name: pr-review
description: Revisão de PR em quatro frentes independentes — convenções do repositório, arquitetura (agente revisor-arquitetura), correção e segurança do código (agente revisor-codigo) e fidelidade à spec da unidade — antes de abrir ou fazer merge do PR.
---

Revisa as mudanças desde um ponto fixo (normalmente a `main`, ou um commit
informado pelo usuário) em quatro frentes **independentes**. Não misture as
frentes nem deixe uma esconder os problemas da outra.

Duas frentes são delegadas a agentes em `.claude/agents/`, que rodam com
contexto limpo e por isso não herdam as suposições de quem escreveu o
código:

| Frente | Quem faz |
|---|---|
| Convenções | Esta skill |
| Arquitetura | Agente `revisor-arquitetura` |
| Correção e Segurança | Agente `revisor-codigo` |
| Spec | Esta skill |

Lance os dois agentes **em paralelo** logo depois de fixar o diff, passando
a referência do diff, o número do PR ou da issue e o caminho da spec. Faça
as frentes "Convenções" e "Spec" enquanto eles trabalham.

## 1. Fixar o diff

Confirme a referência (padrão: merge-base com a `main`) e garanta que o diff
não está vazio. Se não houver mudanças, diga isso e pare.

## 2. Frente "Convenções"

Fontes: `AGENTS.md` e `docs/metodo.md` (branch, Conventional Commits,
corpo do PR, quando um ADR é obrigatório, convenções de código).

Sempre verifique, como base fixa:

- **Existem testes** cobrindo o caminho feliz e os erros esperados da
  lógica nova ou alterada? Regra de negócio nova sem teste é sempre
  reportada.
- **Nomes obscuros**, duplicação óbvia e mistura de responsabilidades num
  mesmo módulo (julgamento, não checklist automático).
- **Documentação** atualizada (README ou `docs/`) se o comportamento mudou.

## 3. Frente "Arquitetura" (agente `revisor-arquitetura`)

ADRs, fronteiras entre pacotes, contratos entre serviços, desenho de
infraestrutura e necessidade de ADR novo. Critérios completos em
`.claude/agents/revisor-arquitetura.md`.

## 4. Frente "Correção e Segurança" (agente `revisor-codigo`)

Critérios completos em `.claude/agents/revisor-codigo.md`; o resumo abaixo
vale como referência.

Leia o código de fato, não só o diff isolado, o suficiente para julgar se
ele faz o que deveria. Reporte cada achado com o cenário concreto que
quebra (entrada ou estado → resultado errado), e não só "parece
arriscado".

**Bugs de lógica:** caso de borda não tratado (lista vazia, valor zero,
campo opcional ausente), condição invertida, erro de arredondamento em
valores monetários, estado inconsistente se uma etapa falhar no meio.

**Regras centrais do projeto.** O modelo conversa, o backend decide:

- **Teto:** o valor do teto vem só do backend. Mensagens do chat e
  argumentos do modelo não podem alterá-lo. O saldo disponível é teto −
  gastos confirmados − reservas pendentes. A reserva é feita antes da
  assinatura e de forma atômica (duas compras simultâneas não passam do
  teto). Falha na liquidação libera a reserva.
- **Antes de assinar:** rede, ativo, destinatário (`payTo`) e valor da
  oferta são validados contra o esperado. Uma oferta diferente não é
  assinada.
- **Chave da carteira:** nunca em variável de ambiente em texto claro,
  arquivo, Git, prompt ou log. A assinatura é feita pelo KMS, e `kms:Sign`
  é permitido só à role de pagamento, nessa chave.
- **Acesso:** toda rota que inicia tarefa, configura o teto ou aciona o
  buyer valida o access token do Cognito; sem token, `401`, sem criar
  tarefa nem iniciar compra. As rotas do seller ficam sem Cognito e são
  protegidas pelo x402.
- **Dado comprado é dado:** o conteúdo vindo do seller nunca é tratado como
  instrução para o agente.

**Segurança geral:** entrada do usuário ou do modelo usada sem validação em
query, comando ou payload para outro serviço; segredo ou credencial no
diff; permissões IAM com curinga sem justificativa; supressão do cdk-nag
sem motivo; qualquer passo de deploy no CI; vulnerabilidades comuns do
stack (injection, XSS, SSRF) em código exposto a entrada externa.

## 5. Frente "Spec"

Ache a spec da unidade: pela linha `Spec:` do corpo do PR, ou pela issue
fechada pelo PR (`Closes #N`) → unidade pai → `specs/<NN>-<slug>/`. Se a
mudança não tem spec associada (correção pontual), diga isso explicitamente
e pule esta frente.

Com a spec em mãos, confira:

- O código implementa o que o `spec.md` descreve (histórias e critérios de
  aceite), sem inventar comportamento que ela não prevê e sem deixar de
  fora algo que ela prevê.
- A task fechada pelo PR está de fato completa.
- Divergências do `plan.md` são aceitáveis (é só um guia); divergências do
  `spec.md` precisam ser sinalizadas.

## 6. Reportar

Quatro seções separadas: "Convenções", "Arquitetura", "Correção e
Segurança" e "Spec", cada uma com os seus achados, do mais grave para o
menos grave. Traga os achados dos agentes como vieram, sem suavizar; se
discordar de algum, diga por quê ao lado. Não junte as listas. Sem spec
associada: pule a seção "Spec" com uma nota explicando o motivo.

Achado **bloqueante** de qualquer frente impede abrir o PR até ser
corrigido ou até a pessoa decidir aceitá-lo de forma explícita.
