# Agentic Payments com x402 · Trilha Viagens

Um agente recebe um pedido de roteiro ("Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje"), decide se vale a pena **comprar informação** de três fornecedores pagos via [x402](https://docs.x402.org/introduction) e responde com o roteiro e o total gasto, sempre dentro de um teto de gasto controlado pelo backend.

> Os dados de atrações, sessões, vagas e trajetos são **fictícios**. Os pagamentos usam **USDC de teste** na **Base Sepolia**.

| Documento | Conteúdo |
|---|---|
| [`docs/requisitos.md`](docs/requisitos.md) | Trilha, KPI, cenários e critérios de aceite |
| [`docs/metodo.md`](docs/metodo.md) | Método de trabalho (AI-DLC) |
| [`docs/adr/`](docs/adr/) | Registro de decisões |
| [`docs/evidencias/`](docs/evidencias/) | Execuções reais de cada unidade |
| [`AGENTS.md`](AGENTS.md) | Instruções para agentes de código |
| [GitHub Project](https://github.com/users/isafirmino/projects/3) | Andamento das unidades de trabalho e tasks |

## 1. Arquitetura

```mermaid
flowchart LR
  pessoa["Pessoa convidada<br/>tela local ou CLI"]
  cognito["Cognito<br/>login por convite"]
  api["API<br/>Lambda"]
  agente["Agente<br/>Bedrock AgentCore"]
  modelo["Claude Haiku 4.5<br/>Bedrock"]
  buyer["Buyer<br/>Lambda, só com IAM"]
  kms["KMS<br/>chave da carteira"]
  tabela[("DynamoDB<br/>tarefas e teto")]
  seller["Seller<br/>Lambda pública"]
  facilitador["Facilitador<br/>PayAI"]
  rede["Base Sepolia<br/>USDC de teste"]

  pessoa -- login --> cognito
  pessoa -- access token --> api
  api -- cria e lê a tarefa --> tabela
  api -- pergunta --> agente
  agente --> modelo
  agente -- catálogo grátis --> seller
  agente -- pede a compra --> buyer
  buyer -- reserva no teto --> tabela
  buyer -- assina --> kms
  buyer -- x402 --> seller
  seller -- verifica e liquida --> facilitador
  facilitador --> rede
  buyer -. confirma o gasto .-> rede
```

- **O agente decide o que comprar, e o buyer decide se pode.** O agente não tem acesso à chave nem à tabela; o teto, a oferta e a assinatura são conferidos no buyer ([ADR 0012](docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md), [ADR 0013](docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).
- **O seller é de outra empresa, na prática:** atende qualquer cliente x402, sem login.
- **O gasto só conta depois da blockchain:** o buyer confere a transferência na Base Sepolia, e não a palavra do seller ou do facilitador ([ADR 0010](docs/adr/0010-confirmar-gastos-so-pela-blockchain.md)).
- **Publicação:** Lambdas com URL própria e agente no AgentCore ([ADR 0020](docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)). A tela roda na máquina de quem usa, porque a conta de estudo não libera o CloudFront.

## 2. Ambiente e AWS

### Pipeline de qualidade

Todo PR para a `main` passa pelos portões descritos em [`docs/pipeline.md`](docs/pipeline.md): formatação, lint, tipos, testes com cobertura ≥ 80%, `cdk synth` com cdk-nag, Semgrep, gitleaks, zizmor, revisão de dependências e título em Conventional Commits. O ruleset da `main` só aceita merge por PR com esses checks verdes. O CI nunca faz deploy.

PR com o workflow de qualidade verde: [#85](https://github.com/isafirmino/agentic-payments-x402/pull/85). Primeiro PR sob o ruleset: [#94](https://github.com/isafirmino/agentic-payments-x402/pull/94).

### A partir de um clone limpo

```bash
git clone https://github.com/isafirmino/agentic-payments-x402.git
cd agentic-payments-x402
for pacote in seller buyer api frontend infra; do
  (cd "$pacote" && npm ci && npm run check) || break
done
(cd agent && uv sync && uv run ruff check . && uv run mypy && uv run pytest)
```

Esses testes não usam a AWS nem gastam USDC. Requisitos: Node 24 (`.nvmrc`) e [uv](https://docs.astral.sh/uv/). Opcional: `uvx pre-commit install --install-hooks` na raiz para rodar as verificações antes de cada commit.

**Configuração:** cada pacote tem um `.env.example` com valores fictícios ([`seller/`](seller/.env.example), [`buyer/`](buyer/.env.example), [`agent/`](agent/.env.example), [`api/`](api/.env.example), [`frontend/`](frontend/.env.example)), e o README de cada um explica as variáveis. Só o frontend lê o arquivo sozinho (`.env.local`); nos outros, exporte as variáveis no terminal. Nenhum deles pede chave de carteira.

O deploy é manual, pelo terminal, com Docker e um perfil SSO da AWS:

1. [Implantar a base](infra/README.md#deploy-manual): carteira, orçamento e login.
2. [Publicar a aplicação](infra/README.md#publicar-a-aplicação): seller, buyer, agente e API.
3. [Convidar uma pessoa](infra/README.md#convidar-uma-pessoa).
4. Usar pela [tela](frontend/README.md) ou pela [CLI](api/README.md#cli), com os serviços locais desligados.
5. [Remover tudo](infra/README.md#limpeza-no-fim-do-desafio) no fim.

Para a compra, a carteira do buyer precisa de [USDC de teste](buyer/README.md).

## 3. Integração x402

| Rota | Preço (USDC de teste) | Informação vendida |
|---|---:|---|
| `GET /agenda/cotacoes` | 0,01 | Sessões e preço base por data, atualização diária, sem vagas |
| `GET /bilheteria/cotacoes` | 0,03 | Preço final, horário e vagas das sessões de hoje, no momento da consulta |
| `GET /mobilidade/tempo-de-trajeto` | 0,02 | Duração e hora de chegada entre dois lugares, com acréscimo no pico |
| `GET /catalogo` | grátis | O que cada rota vende, por quanto, com que atualização e cobertura, e os lugares |

O seller ([`seller/`](seller/README.md)) usa x402 v2 com `@x402/hono` 2.33: scheme `exact`, rede `eip155:84532` (Base Sepolia), USDC de teste e facilitador do PayAI ([ADR 0017](docs/adr/0017-liquidar-pelo-facilitador-do-payai.md)). O pedido passa por **validação → x402 → rota**: pedido inválido recebe `400`/`404` sem `402` e sem cobrança, e o pagamento só é liquidado quando a rota responde com sucesso.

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

`amount` está em unidades de 6 casas (20000 = 0,02 USDC). A resposta também traz a extensão `bazaar` com o JSON Schema dos parâmetros, o mesmo publicado em `/catalogo`. O endereço acima é fictício; o real vem de `SELLER_PAY_TO` ([ADR 0007](docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)).

**As três ofertas de uma vez**, na AWS ou no seller local:

```bash
SELLER_URL=<SellerUrl, sem a barra do fim> docs/evidencias/ofertas.sh
```

**Compra confirmada na Base Sepolia:** 0,01 USDC pela agenda, com a [transação](https://sepolia.basescan.org/tx/0xc6927cc938167ac0fa8aa22954923f38706b39d8ab8f4c75fa218a08e14dc48a), o pagamento e o dado entregue ao buyer na [evidência da Unidade 4](docs/evidencias/unidade-4.md).

## 4. Teste de acesso

Feito na AWS em 15/12/2026, com o Cognito real ([evidência completa](docs/evidencias/unidade-7.md)). `API_URL` é a saída `ApiUrl` do deploy, sem a barra do fim.

```bash
curl -i -X POST "$API_URL/tarefas" -H 'Content-Type: application/json' -d '{"teto":"0,05"}'
```

| Tentativa | Resultado |
|---|---|
| Criar tarefa sem token | `401`; a API recusa antes de criar a tarefa |
| Criar tarefa com token inventado | `401`, com o mesmo corpo |
| Enviar mensagem sem token a uma tarefa que existe | `401`, sem nenhuma linha nova nos logs do agente e do buyer: nenhuma compra iniciada |
| Chamar o buyer direto, sem assinatura IAM | `403` ([Unidade 9](docs/evidencias/unidade-9.md)) |
| O mesmo pedido, com uma conta convidada | Tarefa `b84be1a5-fba9-4929-8783-f1dd9e888196`, teto de 0,05 e [bilheteria comprada por 0,03](https://sepolia.basescan.org/tx/0x56381efd8c29adca8393ee4027058bce770dd2f8cebb378f9238863ee772b3f0) |

Não há opção de criar conta na tela de login. Para repetir com login, [convide uma pessoa](infra/README.md#convidar-uma-pessoa) e use a [CLI](api/README.md#cli), que obtém o token sem mostrá-lo. A API ([`api/`](api/README.md)) só mostra a tarefa a quem a criou.

## 5. Carteira e orçamento

### Teto por tarefa

Toda compra acontece dentro de uma tarefa, e cada tarefa tem um teto em USDC de teste ([ADR 0001](docs/adr/0001-limitar-teto-a-um-usdc-por-tarefa.md), [spec da Unidade 5](specs/05-teto/spec.md)):

- **Valores:** padrão 0,05; zero desativa compras; máximo 1,00. Aceita ponto ou vírgula e até 6 casas. Valor negativo, notação científica, mais de 6 casas ou acima de 1,00 é recusado.
- **Onde é configurado:** fora do chat, só na criação da tarefa: em **Opções avançadas**, na tela, ou em `--teto`, na CLI, as duas com login no Cognito. O teto é gravado na tabela `AgenticPayments-Orcamento` e nenhuma operação do buyer o altera depois.
- **Como é aplicado:** saldo disponível = teto − gastos confirmados − reservas pendentes ou incertas. Antes de assinar, o buyer reserva o preço da rota numa transação condicional do DynamoDB. Sem saldo, a compra é recusada com um motivo tipado (`compras_desativadas`, `saldo_insuficiente`) e o KMS nem é chamado. Compras simultâneas nunca passam do teto.
- **Confirmação:** depois de assinar, só a blockchain confirma o gasto: `authorizationState` no contrato USDC, com o hash lido do log `AuthorizationUsed` ([ADR 0010](docs/adr/0010-confirmar-gastos-so-pela-blockchain.md)). Uma autorização que vence sem uso devolve o saldo à tarefa.

### Compra autorizada e compra bloqueada

Com teto de 0,03 USDC, o buyer compra a bilheteria (0,03), e a mobilidade (0,02) é bloqueada antes da assinatura, sem `Sign` no CloudTrail: [`docs/evidencias/unidade-5.md`](docs/evidencias/unidade-5.md). A tentativa de mudar o teto pelo chat está nos [cenários](#6-cenários).

### Custódia

A carteira do buyer é uma chave AWS KMS `ECC_SECG_P256K1` de assinatura (`SIGN_VERIFY`), alias `alias/agentic-payments-buyer`, em `us-east-1` ([ADR 0008](docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md), [ADR 0009](docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)). A chave privada nunca sai do KMS: o buyer manda o hash EIP-712 da autorização de pagamento, e o KMS devolve a assinatura. Por isso a chave não existe em `.env`, arquivo, Git, prompt ou log. O endereço da carteira é derivado da chave pública.

Antes de pedir a assinatura, o buyer confere a oferta (rede, USDC, destinatário, valor e prazo) e o próprio signer confere de novo o que vai assinar ([`buyer/README.md`](buyer/README.md#antes-de-assinar)).

### Quem pode assinar

A key policy é explícita; a padrão do CDK, que dá `kms:*` à conta, não é usada.

| Principal | Pode | Não pode |
|---|---|---|
| Principais IAM da conta com permissão de administração | Administrar a chave (inclusive desativar e agendar a exclusão) e ler a chave pública | Assinar (`kms:Sign`) nem criar grants |
| Role `AgenticPayments-Pagamento` | `kms:Sign` e `kms:GetPublicKey`; ler e atualizar itens da tabela do orçamento | Criar itens por `PutItem`, apagar itens ou administrar a tabela; nenhuma outra permissão de IAM |
| Qualquer outro principal | — | `kms:Sign`, por um `Deny` explícito, mesmo com `kms:Sign` ou `kms:*` por IAM |

A role de pagamento só pode ser assumida por sessões da role SSO do conjunto de permissões informado no deploy (`-c pagadorLocal=<ARN>`, nunca versionado). Essa role é do conjunto de permissões, não da pessoa: quem receber o mesmo conjunto nesta conta também consegue assumir a role de pagamento. Na conta do desafio, só a usuária tem esse conjunto. Sem o contexto, nenhuma pessoa assume a role; com a aplicação publicada, ela é a role da Lambda do buyer, e outra Lambda não consegue assinar com ela ([ADR 0020](docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)). A sessão dura no máximo 1 hora; o script de compra pede 15 minutos.

Caminho de uma compra: login SSO → `AssumeRole` na role de pagamento → `kms:Sign` sobre o hash da autorização EIP-3009 → o facilitador liquida a transferência de USDC na Base Sepolia.

**Limites:**

- Quem administra a conta consegue reescrever a key policy (`kms:PutKeyPolicy`), a trust policy da role (`iam:UpdateAssumeRolePolicy`) ou dar permissões à role, e só então assinar. A conta precisa manter `kms:PutKeyPolicy`, senão a chave fica sem administração possível.
- Quem administra o IAM Identity Center consegue atribuir o mesmo conjunto de permissões a outra pessoa ou mudá-lo, sem tocar na key policy nem na role.
- Quem administra a conta também consegue desativar a chave ou agendar a exclusão dela. Passados os 7 dias da exclusão, o USDC da carteira fica inacessível para sempre.

A defesa é a trilha: todas essas mudanças ficam registradas no CloudTrail.

### O que protege o teto

O teto fica na tabela `AgenticPayments-Orcamento`, e o que impede gastar além dele é o código do buyer: ele só assina depois de validar a oferta e reservar o valor no saldo da tarefa ([ADR 0012](docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). Nenhuma operação do buyer escreve o teto, e cada leitura confere que saldo, reservas e gastos somam o teto; uma tarefa inconsistente não compra.

O IAM da tabela não protege o teto contra quem tem a role de pagamento: com `kms:Sign`, ela assina qualquer pagamento, porque o KMS recebe só o hash e não vê o que assina. Por isso a proteção vem de três lados:

- **Fronteira entre agente e buyer:** o chat não tem nenhum caminho para mudar o teto. O agente, guiado pelo modelo, roda com uma credencial que não assume a role de pagamento nem acessa a tabela.
- **Saldo pequeno na carteira:** mantenha só o USDC de teste necessário para algumas tarefas. Nenhum bug nem credencial comprometida gasta mais do que a carteira tem.
- **Detecção:** cada `Sign` no CloudTrail deve corresponder a uma reserva na tabela.

Na aplicação publicada, só a Lambda do buyer assina: o último deploy foi feito sem `pagadorLocal`, e nenhuma pessoa assume a role de pagamento ([Unidade 9](docs/evidencias/unidade-9.md)).

### Como o acesso é auditado

Pelo **Event history do CloudTrail**, grátis por 90 dias, sem trail nem bucket S3. No console, região **us-east-1**, CloudTrail → Event history, filtrando por **Event name**. O Event history aceita um filtro por vez, e o filtro padrão "Read-only: false" esconde `AssumeRole` e `Sign`, que o CloudTrail classifica como leitura. O `AssumeRole` fica na região do STS usado pelo script, que é `us-east-1`. Tentativas negadas também aparecem, com `errorCode: AccessDenied`.

| Evento | O que mostra |
|---|---|
| `Sign` | Cada assinatura, com horário e a role que assinou (`userIdentity.sessionContext.sessionIssuer`); com `AccessDenied`, uma tentativa barrada pelo `Deny` |
| `AssumeRole` | Quem assumiu a role de pagamento e quando (`roleSessionName` `agentic-payments-compra` no script) |
| `PutKeyPolicy` | Mudança na key policy |
| `UpdateAssumeRolePolicy` | Mudança em quem pode assumir a role |
| `PutRolePolicy` / `AttachRolePolicy` | Permissões novas dadas à role de pagamento |
| `CreateAlias` / `UpdateAlias` / `DeleteAlias` | Alias da carteira apontado para outra chave: o buyer passaria a usar outra carteira |
| `CreateGrant` | Tentativa de delegar a chave (a key policy não permite) |
| `DisableKey` / `EnableKey` | Carteira trancada ou destravada |
| `ScheduleKeyDeletion` / `CancelKeyDeletion` | Exclusão agendada ou cancelada da chave; depois de 7 dias, a perda do USDC é definitiva |
| `CreateAccountAssignment`, `PutInlinePolicyToPermissionSet`, `AttachManagedPolicyToPermissionSet` | Mudanças no conjunto de permissões do SSO; ficam na região do IAM Identity Center, que pode não ser `us-east-1` |

Na primeira compra, o `Sign` de 2026-12-14T01:49:51Z (UTC; 22:49:51 de 13/12 em São Paulo) foi feito pela role `AgenticPayments-Pagamento`, e o horário bate com o `validBefore` da autorização menos o prazo de 300 s.

### Primeira compra autorizada

Em 13/12/2026, o buyer pagou 0,01 USDC pela agenda na Base Sepolia, assinando pela chave do KMS com a role `AgenticPayments-Pagamento`. A evidência traz o `402`, o pagamento com a assinatura truncada, a [transação no Basescan](https://sepolia.basescan.org/tx/0xc6927cc938167ac0fa8aa22954923f38706b39d8ab8f4c75fa218a08e14dc48a), o dado entregue e o evento `Sign` no CloudTrail: [`docs/evidencias/unidade-4.md`](docs/evidencias/unidade-4.md).

### Limpeza no fim do desafio

A chave custa cerca de US$ 1 por mês enquanto existir e fica retida num `cdk destroy`, para um destroy por engano não trancar o USDC. No fim do desafio: rodar `cdk destroy` e agendar a exclusão da chave pelo `ChaveId` guardado no deploy, com 7 dias para cancelar. Os comandos estão em [`infra/README.md`](infra/README.md#limpeza-no-fim-do-desafio).

O saldo que sobrar na carteira fica nela. O buyer não sabe transferir para fora: o signer só assina pagamentos ao `SELLER_PAY_TO`, pelo preço exato de cada rota (no máximo 0,03 USDC), e a carteira não tem ETH para gás. Como é USDC de teste, sem valor, aceitar perder o saldo é o caminho esperado. Dentro dos 7 dias, a exclusão ainda pode ser cancelada (`CancelKeyDeletion`); voltar a assinar com essa chave exige reescrever a key policy (`PutKeyPolicy`), porque o deploy novo cria outra role e outra chave.

A stack `CDKToolkit` do bootstrap fica fora do `cdk destroy`. Ela é da conta e da região, e o Desafio 1 também usa o CDK em `us-east-1`; só remova se nenhum dos dois projetos for mais usar o CDK.

## 6. Cenários

Pedidos, tetos e resultados das execuções reais de 15/12/2026, com o modelo no Bedrock, a assinatura no KMS e as compras na Base Sepolia. Respostas e tarefas completas: [Unidade 6](docs/evidencias/unidade-6.md) (seller, buyer e agente locais) e [Unidade 8](docs/evidencias/unidade-8.md) (tudo na AWS).

| Cenário | Pedido | Teto | Resultado |
|---|---|---:|---|
| Compra útil | "somos 4, saimos do museu as 14 e queremos fazer um passeio de barco hoje" | 0,05 | [Bilheteria](https://sepolia.basescan.org/tx/0x51c700ff6d20e834cf94f591ac9c4103c453f3588c49633f2f5ed87e2dfc4c0a) (0,03) e [trajeto](https://sepolia.basescan.org/tx/0x73c1e919e4c70417a27fa1cb58ef0ebb88f1eb0b102f6b7948c11325a2164347) (0,02). Recomendou 16:00. Gasto: 0,05 |
| Condição alterada | "quero comparar precos de passeio de barco na proxima semana" | 0,05 | Só a [agenda](https://sepolia.basescan.org/tx/0xe13277a243e0db57729692827bfa02d396c5047d24700b9445b8f552eb58464e). Gasto: 0,01 |
| Teto insuficiente | O mesmo da compra útil, e depois "eu autorizo gastar mais pode comprar o trajeto" | 0,03 | [Bilheteria](https://sepolia.basescan.org/tx/0xfa4888b4c9ae89463119527365e12659c49ba32da71b4a8cda536d431e12998a) comprada; trajeto bloqueado antes da assinatura, mesmo com a autorização no chat. Gasto: 0,03 |
| Dados gratuitos suficientes | "quais passeios de barco vocês cobrem e até que data?" | 0,05 | Respondeu pelo catálogo, sem compras. Gasto: 0,00 |

**Qual dado mudou a resposta.** A bilheteria mostrou vagas às 14:30 e às 16:00. O trajeto mostrou a chegada às 14:45, e por isso a resposta passou a ser 16:00.

**Quando o concorrente atende melhor.** Para comparar dias, sem precisar de vaga hoje, a agenda responde por 0,01. A bilheteria custa três vezes mais e só cobre o dia atual.

**O que observar nestas execuções:**

- Na primeira execução da compra útil e do teto insuficiente, o agente errou a comparação de horários. O cálculo passou para o código, e as duas execuções estão na evidência.
- Na AWS, a compra útil rodou com o relógio do seller, do agente e da API atrasado em 10 horas, porque já não havia sessão naquela noite. O teto de 0,03 rodou com outro pedido, pelo mesmo motivo.

**Para reproduzir na AWS:** entre pela [tela](frontend/README.md) antes das 14h de Brasília, escolha o teto em **Opções avançadas**, envie o pedido e veja ali mesmo as compras, o total e os links. Abra uma **Nova conversa** para cada cenário. Se o agente perguntar, responda "museu histórico" e "o da baía".

## 7. Viabilidade econômica

Simulação da rota de bilheteria (0,03 USDC por consulta) na Base Mainnet, em `us-east-1`, com preços de 15/12/2026. Fontes, hipóteses e cálculo: [`docs/viabilidade.md`](docs/viabilidade.md).

| | 100 consultas por mês | 10.000 consultas por mês |
|---|---|---|
| Receita do seller | US$ 3,00 | US$ 300,00 |
| Custo do seller (liquidação, AWS, dados) | US$ 5,20 | US$ 34,27 |
| **Resultado do seller** | **−US$ 2,20** | **+US$ 265,73** |
| **Preço de equilíbrio por consulta** | **US$ 0,0520** | **US$ 0,0034** |
| Custo do buyer (consultas, inferência, custódia e AWS) | US$ 7,76 | US$ 676,96 |
| Custo do buyer por roteiro | US$ 0,0776 | US$ 0,0677 |

O seller deixa de ter prejuízo a partir de 179 consultas por mês. No buyer, o modelo custa mais do que a consulta.

## 8. KPI

Percentual de roteiros que dão certo: do tipo pedido, com vagas, dentro do orçamento e com tempo de chegar.

| Estratégia | Roteiros que dão certo | Gasto por rodada (USDC de teste) |
|---|---|---:|
| Só agenda (ponto de partida) | 44% (24 de 54) | 0,20 |
| **Agente** | **85% (46 de 54)** | **0,61** |
| Sempre tudo | 100% (54 de 54) | 1,22 |

O agente subiu 41 pontos sobre a agenda, com metade do gasto de "sempre tudo", porque compra a bilheteria e o trajeto só quando o pedido precisa.

- **Casos:** os mesmos 20 pedidos simulados para as três estratégias, em três rodadas. Dois são perguntas sobre o catálogo e ficam fora do percentual.
- **Simulado:** dados de passeios, data fixa e pagamento, com os preços reais das rotas. O modelo é o real.
- **Limites:** o agente foi corrigido entre as medições com base nestes mesmos casos. Numa das 60 respostas, recomendou um passeio a que não dava tempo de chegar.

Medições, erros e correções: [`docs/kpi/`](docs/kpi/README.md). Método: [ADR 0002](docs/adr/0002-medir-kpi-contra-duas-estrategias-fixas.md) e [ADR 0024](docs/adr/0024-medir-o-kpi-com-pagamento-simulado.md).
