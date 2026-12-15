# 0003 — Usar TypeScript e Python, com um pacote por parte

Status: aceita

Data: 2026-12-12

## Contexto

O projeto tem seis partes: seller (API x402), buyer (teto, reservas, validação da oferta, assinatura via KMS e cliente x402), agente, API autenticada, frontend e infraestrutura. O pipeline precisa saber quais linguagens verificar, e o workshop usa só TypeScript.

Fatos que pesaram:

- As bibliotecas do x402 mais completas são as de TypeScript (`@x402/express`, `@x402/fetch`, `@x402/evm`), e a assinatura EVM usa o `viem`, que aceita uma conta com assinatura externa: o caminho para assinar com o KMS sem a chave sair dele. Os quickstarts em Python mostram só a chave carregada de variável de ambiente, o que o enunciado proíbe.
- O agente com Strands no Bedrock AgentCore já foi construído e validado em Python no Desafio 1.

## Decisão

- **TypeScript** em `seller`, `buyer`, `api`, `frontend` e `infra` (CDK).
- **Python** em `agent` (Strands), que chama o buyer como ferramenta.
- **Um pacote por pasta**, cada um com as próprias dependências e os mesmos scripts de verificação; o pipeline roda uma vez por pacote.

## Alternativas consideradas

- **Tudo em TypeScript, inclusive o agente:** um pipeline só, mas sem o aprendizado já validado do Strands em Python no AgentCore.
- **Tudo em Python:** um pipeline só, mas sem um caminho documentado para conectar o KMS ao cliente x402.
- **Monorepo com workspaces:** um lockfile só, mas acopla as atualizações de dependências de partes independentes.

## Consequências

- O job `quality` tem uma parte para TypeScript (Prettier, ESLint, `tsc`, Vitest) e outra para Python (ruff, verificação de tipos, pytest).
- O contrato entre o agente (Python) e o buyer (TypeScript) precisa de teste de integração.
- O signer KMS para o `viem` precisa ser validado cedo (task #25), porque é a premissa principal desta escolha. Se ela falhar, este ADR é revisto.

## Emenda — 2026-12-15 (#47)

O `api/` é a exceção à regra de cada pacote ter só as próprias dependências: ele usa o `buyer/` por dependência local (`file:../buyer`) para criar e ler a tarefa, interpretar o teto e listar as reservas.

- **Por quê:** essas regras decidem quanto pode ser gasto. Uma segunda cópia poderia divergir da que o buyer aplica.
- **Limite:** só os módulos `config`, `precos`, `reserva`, `tarefa` e `teto`, nenhum deles com acesso ao KMS. Um teste do `api/` fixa essa lista. Mudar um deles exige rodar as verificações dos dois pacotes, como o CI faz.
- **Alternativas:** duplicar o código com um contrato entre os pacotes (duas fontes para a regra do teto); extrair um terceiro pacote (mais um lockfile para poucos arquivos; vale rever se surgir outro consumidor); workspaces (a objeção original continua).
- **Custo:** o `buyer/` precisa ser instalado antes do `api/`, e o SDK do DynamoDB fica na mesma versão nos dois.
