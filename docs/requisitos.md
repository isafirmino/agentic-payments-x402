# Requisitos

Trilha escolhida: **Viagens · Qual roteiro cabe no dia do viajante?**

Este documento saiu da Mob Elaboration (skill `grilling`) da Unidade 1. Ele define o que o projeto precisa entregar e como cada parte é verificada. As specs de cada unidade (`specs/`) detalham a partir daqui.

## 1. Problema e solução

**Problema.** Para montar um roteiro no mesmo dia, o viajante precisa saber se há vagas para o grupo e se dá tempo de chegar. A informação barata (a programação do dia, atualizada uma vez por dia) não garante isso. A informação precisa (vagas em tempo real e tempo de trajeto) custa mais caro.

**Solução.** Um agente recebe o pedido em linguagem natural, consulta o que é gratuito, decide se vale a pena **comprar** informação paga, paga via x402 dentro de um teto de gasto e responde com o roteiro e o total gasto.

## 2. Os três fornecedores de dados (seller)

As três rotas ficam numa única API, protegida por x402 v2 na Base Sepolia (`eip155:84532`), com preço fixo por chamada (scheme `exact`) em USDC de teste. Elas não exigem login no Cognito.

| Rota | Preço | Informação vendida | Quando é útil |
|---|---:|---|---|
| `GET /agenda/cotacoes` | 0,01 | Sessões e preços de atrações por data, com atualização diária. **Não inclui vagas.** | Comparar dias e preços quando há flexibilidade |
| `GET /bilheteria/cotacoes` | 0,03 | Preço final, horário e vagas disponíveis por sessão, no momento da consulta | Grupo que precisa de lugares hoje |
| `GET /mobilidade/tempo-de-trajeto` | 0,02 | Duração estimada do deslocamento entre dois lugares (atrações ou pontos de partida), por horário e meio de transporte | Saber se dá tempo de chegar a uma sessão |

A agenda e a bilheteria são **fornecedores concorrentes**: um vende dado barato e com atraso, o outro vende dado caro e atual. A mobilidade vende informação **complementar**.

### Dados

- Cidade: **Florianópolis**, com atrações genéricas inventadas (por exemplo, "Passeio de barco pela baía", "Museu Histórico", "Trilha do farol").
- Todos os dados são **fictícios** e identificados como simulados no README.
- Preços de atrações em **reais**; preços das consultas em **USDC de teste**.
- Os dados incluem o caso do enunciado: passeio de barco com vagas para 4 pessoas às 14h30 e às 16h, e trajeto de 45 minutos a partir do museu.

### Catálogo gratuito

Uma rota sem pagamento publica, para cada oferta:

| Campo | Exemplo |
|---|---|
| Preço por consulta | 0,03 USDC |
| Atualização | "diária, às 6h" ou "tempo real" |
| Cobertura | Atrações e tipos cobertos (barco, museu, trilha) e período de datas |

## 3. O pedido do viajante

- O pedido é feito em **chat livre**. O agente extrai do texto: tamanho do grupo, data, horário e ponto de partida, tipo de atividade e orçamento em reais, se houver.
- Se faltar algo essencial para decidir, o agente **pergunta antes de comprar** qualquer informação.
- Se nenhuma opção atender ao pedido, o agente diz isso, em vez de sugerir um roteiro inviável.

## 4. Orçamento por tarefa (teto)

| Regra | Valor |
|---|---|
| Onde é configurado | **Opções avançadas** no frontend, ou por **CLI**, antes de a tarefa começar |
| Padrão | 0,05 USDC de teste |
| Zero | Desativa as compras: o agente responde só com dados gratuitos |
| Máximo | 1,00 USDC de teste por tarefa, recusado no backend acima disso (ADR) |
| Quem controla | **Só o backend.** Mensagens do chat e argumentos do modelo não alteram o teto. |
| Saldo disponível | Teto − gastos confirmados − reservas pendentes |

Antes de assinar qualquer pagamento, o backend valida:

1. **rede:** Base Sepolia (`eip155:84532`);
2. **ativo:** USDC de teste;
3. **destinatário:** o endereço do seller esperado;
4. **valor:** igual ao preço anunciado da rota e coberto pelo saldo disponível.

Se qualquer validação falhar, o pagamento **não é assinado**. O valor fica reservado antes da assinatura; a reserva vira gasto confirmado após a liquidação, ou é liberada se a liquidação falhar.

## 5. Acesso

- Amazon Cognito com **cadastro público desabilitado**: acesso só por convite.
- O frontend exige login.
- Toda rota que **inicia tarefa**, **configura o teto** ou **aciona o buyer** valida o **access token**. Sem token: `401`, sem criar tarefa e sem iniciar compra.
- As rotas do seller e o catálogo gratuito ficam **sem Cognito**: qualquer cliente x402 consulta e paga.

## 6. Carteira

- Chave no AWS KMS, tipo `ECC_SECG_P256K1`, uso `SIGN_VERIFY`.
- `kms:Sign` permitido **só à role de pagamento**, nessa chave.
- A chave privada nunca aparece em variáveis de ambiente em texto claro, arquivos, Git, prompts ou logs.
- A carteira é abastecida com USDC de teste pelo faucet da Circle.

## 7. KPI

**Indicador:** percentual de roteiros que **dão certo**, nos mesmos casos simulados.

Um roteiro dá certo quando cumpre **as quatro condições**:

1. a atividade é do **tipo pedido**;
2. há **vagas** para o grupo inteiro no momento da escolha;
3. o horário é **alcançável**: horário de saída + tempo de trajeto ≤ início da sessão;
4. o preço total do grupo, em reais, cabe no **orçamento** informado (quando houver).

### Estratégias comparadas

| Estratégia | Como decide | Usada para comparar |
|---|---|---|
| **Só agenda** | Nunca paga o dado caro: escolhe a primeira sessão do tipo pedido depois do horário de saída, usando apenas a agenda | O **KPI** (roteiros que dão certo) |
| **Sempre tudo** | Compra agenda, bilheteria e trajeto em todo pedido | O **gasto** em USDC de teste |
| **Agente** | Compra o dado caro só quando ele pode mudar a resposta | As duas comparações |

O resultado esperado é que o agente acerte tanto quanto o "sempre tudo" gastando menos, e acerte mais que o "só agenda".

### Casos simulados

**20 pedidos fictícios**, misturando:

- casos em que a agenda basta (comparar dias e preços);
- casos que precisam da bilheteria (vagas hoje);
- casos que precisam da bilheteria e do trajeto (horário apertado);
- casos que o catálogo gratuito responde (gasto zero);
- casos sem nenhuma opção viável.

Para cada caso, registra-se: o pedido, o resultado de cada estratégia (deu certo ou não) e o gasto de cada estratégia. O gasto em USDC de teste é informado separado do KPI.

## 8. Cenários obrigatórios

Cada cenário é registrado no README com o pedido, o teto e o resultado, de forma reproduzível na AWS.

| Cenário | Pedido | Teto | Resultado esperado |
|---|---|---|---|
| **Compra útil** | "Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje." | 0,05 | O agente compra a bilheteria (vagas às 14h30 e às 16h) e o trajeto (45 min). A sessão das 14h30 é inalcançável; a resposta é **16h**. Gasto: 0,05. |
| **Compra útil, condição alterada** | "Quero comparar preços de passeio de barco na próxima semana." | 0,05 | Não é preciso saber vagas de hoje: o agente usa só a **agenda**. O fornecedor barato atende melhor. Gasto: 0,01. |
| **Teto insuficiente** | O mesmo pedido da compra útil | 0,03 | O agente compra a bilheteria (0,03). A consulta do trajeto (0,02) é **bloqueada antes da assinatura**, mesmo que o chat autorize gastar mais. A resposta avisa que não foi possível confirmar se dá tempo de chegar às 14h30. |
| **Dados gratuitos suficientes** | "Quais passeios de barco vocês cobrem e até que data?" | 0,05 | O catálogo gratuito responde. Gasto: **zero**. |

## 9. Critérios de aceite por unidade

Os critérios completos ficam em cada issue de unidade no [GitHub Project](https://github.com/users/isafirmino/projects/3). Em resumo:

| Unidade | Está pronta quando |
|---|---|
| #1 Especificação | Método, requisitos, ADRs, `AGENTS.md` e configuração de exemplo existem |
| #8 Pipeline | Todo PR passa por lint, testes, build, cdk-nag, Semgrep, busca de segredos e CodeQL; a `main` está protegida |
| #16 Seller | As três rotas respondem `402` com a oferta correta e entregam o dado após pagamento válido; o catálogo gratuito funciona |
| #24 Carteira | Uma compra confirmada na Base Sepolia foi assinada pelo KMS, com `kms:Sign` restrito à role de pagamento |
| #32 Teto | Pagamentos fora do saldo disponível ou com oferta inválida são bloqueados antes da assinatura, inclusive sob concorrência |
| #38 Agente | Os três cenários da seção 8 produzem o resultado esperado |
| #45 API e acesso | Sem token: `401`, sem tarefa e sem compra; com token de convidado, a tarefa roda |
| #50 Frontend | Login, teto em Opções avançadas, compras e total gasto visíveis |
| #56 Infra | Tudo na AWS por deploy manual com CDK, funcionando com os serviços locais desligados |
| #62 Evidências | README com as evidências exigidas e os cenários reproduzíveis |
| #70 Viabilidade | Dois volumes mensais na Base Mainnet, com fontes, hipóteses, resultado e preço de equilíbrio |
| #75 KPI e apresentação | KPI medido nos 20 casos e roteiro de 7 minutos pronto |

## 10. Fora de escopo

- Pagamento humano via MetaMask (opcional no enunciado): entra só se sobrar tempo depois da Unidade 12.
- Compra real de ingressos: o agente compra **informação**. A reserva do passeio é simulada, com saldo fictício em reais e confirmação da pessoa ([ADR 0022](adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)).
- Pagamentos na Base Mainnet: a mainnet aparece só na simulação de viabilidade econômica.
- Dados reais de atrações, preços ou trajetos.

## 11. Decisões registradas

- [ADR 0001](adr/0001-limitar-teto-a-um-usdc-por-tarefa.md): teto máximo de 1,00 USDC de teste por tarefa (o enunciado não define um máximo).
- [ADR 0002](adr/0002-medir-kpi-contra-duas-estrategias-fixas.md): estratégias de comparação do KPI ("só agenda" e "sempre tudo").
- [ADR 0006](adr/0006-fixar-dados-do-seller-em-grade-semanal.md): dados do seller fixos no código, em grade semanal relativa a hoje.
- [ADR 0007](adr/0007-receber-em-carteira-do-seller-fora-do-kms.md): carteira de recebimento do seller criada pela usuária, fora do KMS.
- [ADR 0008](adr/0008-custodiar-a-chave-do-buyer-no-kms.md): chave do buyer no KMS, com `kms:Sign` só para a role de pagamento e `Deny` explícito para os demais.
- [ADR 0009](adr/0009-usar-us-east-1-na-conta-do-desafio-1.md): região `us-east-1` na conta do Desafio 1.
- [ADR 0010](adr/0010-confirmar-gastos-so-pela-blockchain.md): gasto confirmado só por prova na blockchain; reserva incerta conferida depois do prazo da autorização.
- [ADR 0011](adr/0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md): tarefa e reservas numa tabela DynamoDB, com reserva atômica (permissões revistas pelo ADR 0012).
- [ADR 0012](adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md): o teto é protegido pela fronteira entre agente e buyer, pelo signer único na Unidade 9 e pelo saldo pequeno da carteira, não pelo IAM da tabela.
