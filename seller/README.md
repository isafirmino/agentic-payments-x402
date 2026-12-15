# seller

API da trilha Viagens que vende informação via x402 v2 na Base Sepolia, em Hono ([ADR 0005](../docs/adr/0005-servir-o-seller-com-hono-em-lambda.md)). Spec: [`specs/03-seller/spec.md`](../specs/03-seller/spec.md).

| Comando         | O que faz                                                           |
| --------------- | ------------------------------------------------------------------- |
| `npm ci`        | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run dev`   | Sobe o seller em `http://localhost:3000` (porta em `PORT`)          |
| `npm run check` | Formatação, lint, tipos e testes com cobertura mínima de 80%        |

## Configuração

| Variável          | Obrigatória | O que é                                                                                                                                                                           |
| ----------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SELLER_PAY_TO`   | Sim         | Endereço que recebe os pagamentos, com checksum EIP-55 válido (ou todo em minúsculas) ([ADR 0007](../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)). Não é segredo. |
| `FACILITATOR_URL` | Não         | Facilitador x402, `https` (padrão: `https://facilitator.payai.network`, [ADR 0017](../docs/adr/0017-liquidar-pelo-facilitador-do-payai.md))                                       |
| `PORT`            | Não         | Porta do servidor local, inteiro de 1 a 65535 (padrão: 3000). Ignorada na Lambda.                                                                                                 |

O seller se recusa a iniciar se a configuração for inválida. Rede, ativo e preços ficam no código.

```bash
SELLER_PAY_TO=0x1111111111111111111111111111111111111111 npm run dev
curl localhost:3000/saude
curl localhost:3000/catalogo
```

O mesmo app roda na Lambda pelo handler exportado em `src/lambda.ts`.

## Catálogo

`GET /catalogo` é gratuito e é por onde o agente descobre o que pode comprar. Para cada oferta, devolve rota, preço em USDC (texto e unidades inteiras de 6 casas), descrição, atualização, cobertura (tipos e período de datas), parâmetros (JSON Schema), rede e ativo. Também devolve a lista de lugares (`id`, `nome`, `tipo`) que servem de parâmetro nas rotas pagas.

| Oferta     | Rota                           | Preço     | Atualização   | Datas                   |
| ---------- | ------------------------------ | --------- | ------------- | ----------------------- |
| Agenda     | `/agenda/cotacoes`             | 0,01 USDC | diária, às 6h | hoje até 13 dias depois |
| Bilheteria | `/bilheteria/cotacoes`         | 0,03 USDC | tempo real    | só hoje                 |
| Mobilidade | `/mobilidade/tempo-de-trajeto` | 0,02 USDC | tempo real    | sem data                |

Preços, rede (`eip155:84532`) e ativo (USDC na Base Sepolia) ficam em `src/ofertas.ts`, a mesma constante que o middleware x402 lê, para que o catálogo e o `402` nunca divirjam.

Os parâmetros de cada oferta são publicados como JSON Schema gerado do mesmo schema zod que valida o pedido (`src/parametros.ts`), incluindo as regras de combinação em `oneOf` e `not`. Assim o catálogo nunca anuncia um parâmetro que a rota recusa.

## Agenda

`GET /agenda/cotacoes` devolve, para cada data pedida, as atrações com sessões naquele dia, o preço base por pessoa em centavos e os horários. Não traz vagas nem o ajuste da sessão: isso é da bilheteria.

| Parâmetro    | Regra                                                                          |
| ------------ | ------------------------------------------------------------------------------ |
| `data`       | Um dia `AAAA-MM-DD` dentro da cobertura. Use `data` ou o intervalo `de`/`ate`. |
| `de` e `ate` | Intervalo dentro da cobertura (hoje até 13 dias depois), com `de` ≤ `ate`.     |
| `tipo`       | Opcional: `barco`, `museu`, `trilha`, `city-tour` ou `oficina-gastronomica`.   |

A resposta traz `fonte: "agenda"`, `simulado: true`, `atualizadoEm` (6h do dia, ou do dia anterior antes das 6h), `fuso` e `moeda`. Pedido inválido é recusado antes de qualquer cobrança. Parâmetro repetido (`?data=a&data=b`) é recusado, para nunca cobrar por uma resposta que ignorou parte do pedido:

| Status | Código                   | Quando                                                                                        |
| ------ | ------------------------ | --------------------------------------------------------------------------------------------- |
| 404    | `tipo_nao_coberto`       | `tipo=mergulho`; tem precedência sobre os demais erros de parâmetro                           |
| 400    | `parametros_invalidos`   | Falta `data` ou `de`/`ate`, formato errado, data que não existe, parâmetro a mais ou repetido |
| 400    | `intervalo_invalido`     | `de` depois de `ate`                                                                          |
| 400    | `data_fora_da_cobertura` | Data antes de hoje ou depois de 13 dias                                                       |

```bash
curl 'localhost:3000/agenda/cotacoes?data=2026-12-12&tipo=barco'
```

## Bilheteria

`GET /bilheteria/cotacoes` devolve as sessões de **hoje** (fuso `America/Sao_Paulo`) com vagas no momento da consulta e o preço final por pessoa: preço base + taxa de serviço de 10% (arredondada ao centavo, meio centavo para cima) + ajuste da sessão (por exemplo, pôr do sol). Cada sessão traz a composição (`precoBaseCentavos`, `taxaDeServicoCentavos`, `ajusteCentavos`, `precoFinalCentavos`).

| Parâmetro | Regra                                                                                |
| --------- | ------------------------------------------------------------------------------------ |
| `atracao` | Id de uma atração (ver `lugares` no catálogo). Use `atracao` ou `tipo`, não os dois. |
| `tipo`    | Todas as atrações do tipo.                                                           |
| `pessoas` | Opcional, inteiro de 1 a 999: só vêm as sessões com vagas para o grupo inteiro.      |

Sem `atracao` nem `tipo`, vêm todas as atrações, pelo mesmo preço. Sem `pessoas`, vêm todas as sessões do dia, inclusive as lotadas (`vagas: 0`). Não filtra pelo relógio: uma sessão que já passou continua na resposta, porque o horário que importa é o informado pelo viajante. A atração pedida aparece mesmo sem sessão que comporte o grupo (`sessoes: []`). `atualizadoEm` é o instante da consulta.

Erros, além dos da agenda (`parametros_invalidos` e `tipo_nao_coberto`, com a mesma precedência): `404 atracao_inexistente` para id que não é de atração (inclusive ponto de partida).

```bash
curl 'localhost:3000/bilheteria/cotacoes?tipo=barco&pessoas=4'
```

## Mobilidade

`GET /mobilidade/tempo-de-trajeto` devolve o tempo de deslocamento entre dois lugares (atração ou ponto de partida), saindo num horário, e a hora de chegada de cada meio, para o agente saber se dá tempo de pegar uma sessão.

| Parâmetro            | Regra                                                                    |
| -------------------- | ------------------------------------------------------------------------ |
| `origem` e `destino` | Ids de lugares diferentes (ver `lugares` no catálogo)                    |
| `saida`              | Horário `HH:MM`, no fuso `America/Sao_Paulo`                             |
| `meio`               | Opcional: `carro`, `onibus` ou `a-pe`. Sem ele, vêm todos os disponíveis |

A duração vem da tabela de trajetos abaixo. Saída entre 17h e 19h (19h exclusive) é **pico**: carro e ônibus levam 50% a mais, arredondado ao minuto (meio minuto para cima). A pé não tem acréscimo, porque o trânsito não muda a caminhada. A pé só existe na mesma zona. Cada trajeto traz `duracaoMinutos`, `chegada` (`HH:MM`) e `chegadaNoDiaSeguinte`.

Erros, além de `parametros_invalidos` (que inclui origem igual ao destino): `404 lugar_inexistente` para `origem` ou `destino` desconhecidos, e `404 meio_indisponivel` quando o meio pedido não serve para o par (a pé entre zonas diferentes), para nunca cobrar por uma resposta vazia.

```bash
curl 'localhost:3000/mobilidade/tempo-de-trajeto?origem=museu-historico&destino=barco-baia&saida=14:00'
```

## Pagamento x402

As três rotas pagas usam `@x402/hono` 2.33 com `ExactEvmScheme` em `eip155:84532` e o facilitador de `FACILITATOR_URL`. Cada rota encadeia **validação → x402 → rota**:

1. Pedido inválido para na validação, com `400`/`404`, sem `402` e sem falar com o facilitador.
2. Pedido válido sem `PAYMENT-SIGNATURE` recebe `402` com `PAYMENT-REQUIRED`: preço explícito em unidades inteiras de USDC (`amount`), `asset` e domínio EIP-712 (`USDC`/`2`) lidos de `src/ofertas.ts`, `payTo` de `SELLER_PAY_TO` e a extensão `bazaar` com o mesmo JSON Schema do catálogo.
3. Com pagamento verificado, a rota responde; o pagamento só é liquidado se ela responder com status < 400, e a resposta leva `PAYMENT-RESPONSE`. Se a rota falhar ou a liquidação for recusada, o dado não é entregue.

Se o facilitador estiver fora do ar antes da rota, a resposta é `503 facilitador_indisponivel` no formato de erro do seller, sem cobrança, e o motivo vai para o log. O cliente do facilitador tem timeout de 15 s, abaixo do limite de 29 s do API Gateway. `payTo` sai sempre com checksum EIP-55, mesmo que `SELLER_PAY_TO` esteja em minúsculas.

O facilitador paga a taxa da rede com ETH de teste próprio, que pode acabar. Nesse caso, a verificação passa, mas a liquidação pode falhar com `invalid_exact_evm_transaction_failed`, e o buyer mantém o valor reservado como `incerta` até conferir a blockchain. Aconteceu com o `https://x402.org/facilitator`, e por isso o padrão mudou ([ADR 0017](../docs/adr/0017-liquidar-pelo-facilitador-do-payai.md)). Antes de uma demonstração, confira no Basescan o saldo do endereço que enviou a última liquidação. Se ele estiver quase vazio, troque `FACILITATOR_URL`.

Cada requisição gera uma linha JSON de log com `metodo`, `rota`, `status`, `duracaoMs` e, quando a liquidação foi confirmada (`success: true`), `transacao` (o hash). Assinatura e payload do pagamento nunca entram no log.

```bash
curl -si 'localhost:3000/agenda/cotacoes?data=2026-12-14' \
  | grep -i '^payment-required' | cut -d' ' -f2 | tr -d '\r' | base64 -d | jq .accepts
```

Os testes de integração (`test/x402.test.ts`) usam um facilitador simulado: `402` com a oferta, pedido inválido sem cobrança, entrega com `PAYMENT-RESPONSE`, verificação recusada, liquidação recusada e rota que falha sem liquidar. A primeira compra real na Base Sepolia fica na Unidade 4.

## Dados simulados

Todos os dados são fictícios ([ADR 0006](../docs/adr/0006-fixar-dados-do-seller-em-grade-semanal.md)): Florianópolis com atrações inventadas, numa grade semanal que se repete, com cobertura de hoje até 13 dias depois no fuso `America/Sao_Paulo`. Preços em centavos de real.

| Atração                         | Tipo                 | Zona   | Preço base (semana / fim de semana) | Sessões (vagas)                                                           |
| ------------------------------- | -------------------- | ------ | ----------------------------------- | ------------------------------------------------------------------------- |
| Passeio de barco pela baía      | barco                | norte  | R$ 120 / R$ 145                     | 09:00 (0), 11:00 (2), 14:30 (6), 16:00 (8), 17:30 pôr do sol (12, +R$ 30) |
| Passeio de barco na lagoa       | barco                | leste  | R$ 80 / R$ 95                       | 10:00 (10), 15:00 (3)                                                     |
| Museu Histórico                 | museu                | centro | R$ 30                               | 10:00 (30), 13:00 (25), 15:00 visita guiada (0, +R$ 10)                   |
| Museu de Arte                   | museu                | centro | R$ 25                               | 11:00 (15), 16:00 (1)                                                     |
| Trilha do farol                 | trilha               | sul    | R$ 60 / R$ 70                       | 07:00 (10), 15:30 pôr do sol (4, +R$ 15)                                  |
| Trilha das dunas                | trilha               | leste  | R$ 50 / R$ 60                       | 08:00 (0), 16:30 (6)                                                      |
| City tour pelo centro histórico | city-tour            | centro | R$ 90 / R$ 100                      | 09:30 (20), 14:00 (5)                                                     |
| Oficina de frutos do mar        | oficina-gastronomica | centro | R$ 150                              | 18:00 (8); só no fim de semana                                            |

Pontos de partida: Centro (centro), Lagoa da Conceição (leste) e Aeroporto (sul). Mergulho não é coberto. Os museus abrem todos os dias, para que o cenário "saímos do museu às 14h" funcione em qualquer dia.

Trajetos de carro entre zonas, fora do pico (ônibus = carro × 1,5, arredondado ao minuto; a pé só na mesma zona, 25 min):

|            | centro | norte | leste | sul |
| ---------- | -----: | ----: | ----: | --: |
| **centro** |     10 |    45 |    25 |  30 |
| **norte**  |     45 |    15 |    40 |  70 |
| **leste**  |     25 |    40 |    10 |  35 |
| **sul**    |     30 |    70 |    35 |  15 |

O caso do enunciado está garantido em teste: barco pela baía com vagas para 4 às 14h30 e às 16h, 45 minutos de carro do Museu Histórico até o barco e, saindo do museu às 14h com 4 pessoas, nenhuma sessão de barco alcançável antes das 16h (o barco na lagoa às 15h tem só 3 vagas).
