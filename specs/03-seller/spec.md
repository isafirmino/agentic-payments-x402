# 03 — Seller x402 (trilha Viagens)

Issue: #16

## Problema

O agente precisa decidir se vale a pena pagar por informação. Para isso, ele precisa de fornecedores que anunciem preço, cobrem pelo protocolo x402 e entreguem um dado útil e previsível. Sem esse lado da compra, não há o que o buyer pagar nem como medir se a compra mudou a resposta.

## Solução

Uma API única, sem login, com três fornecedores pagos e um catálogo gratuito, sobre dados fictícios de Florianópolis:

- **Agenda** (0,01 USDC): sessões e preço base por data, atualizada diariamente, sem vagas.
- **Bilheteria** (0,03 USDC): sessões de hoje com preço final e vagas no momento da consulta.
- **Mobilidade** (0,02 USDC): tempo de deslocamento entre dois lugares, por horário de saída e meio de transporte.
- **Catálogo** (grátis): o que cada fornecedor vende, por quanto, com que atualização e cobertura, e quais lugares existem.

Cada rota paga responde `402` com a oferta x402 v2 na Base Sepolia e entrega o dado depois de um pagamento válido. Pedido inválido é recusado antes de qualquer cobrança.

## Histórias

1. Como buyer, eu quero consultar o catálogo sem pagar, para saber o que cada fornecedor vende, o preço, a atualização e a cobertura antes de gastar.
2. Como buyer, eu quero listar os lugares cobertos (atrações e pontos de partida) no catálogo, para montar as consultas pagas com identificadores válidos.
3. Como buyer, eu quero que cada rota paga responda `402` com rede, ativo, valor e destinatário, para validar a oferta antes de assinar.
4. Como buyer, eu quero receber o dado e o `PAYMENT-RESPONSE` depois de um pagamento válido, para usar a informação e registrar a liquidação.
5. Como buyer, eu quero comparar sessões e preços base de uma atração em vários dias pela agenda, para decidir sem pagar o dado caro quando há flexibilidade.
6. Como buyer, eu quero ver vagas e preço final das sessões de hoje pela bilheteria, filtrando pelo tamanho do grupo, para escolher uma sessão que comporte todos.
7. Como buyer, eu quero saber quanto tempo leva de um lugar a outro saindo num horário, para saber se dá tempo de chegar a uma sessão.
8. Como buyer, eu quero que um pedido inválido (parâmetro ausente, data fora da cobertura, lugar inexistente) seja recusado antes do `402`, para nunca pagar por uma resposta inútil.
9. Como buyer, eu quero não ser cobrado quando a rota falhar depois de verificar o pagamento, para que erro do seller não consuma o meu teto.
10. Como operadora, eu quero que o seller se recuse a iniciar com configuração inválida, para não anunciar destinatário errado.
11. Como operadora, eu quero logs de cada requisição com o hash da transação, sem dados de assinatura, para ter evidência de liquidação sem expor nada sensível.
12. Como avaliadora, eu quero que os dados sejam identificados como simulados, para não confundir com informação real.

## Critérios de aceite

- [x] `GET /agenda/cotacoes`, `GET /bilheteria/cotacoes` e `GET /mobilidade/tempo-de-trajeto` respondem `402` com `PAYMENT-REQUIRED`: scheme `exact`, rede `eip155:84532`, USDC, preço fixo (0,01, 0,03 e 0,02) e `payTo` do seller.
- [x] O `402` de cada rota declara a extensão de descoberta com o schema dos parâmetros.
- [x] Depois de pagamento verificado e liquidado, a rota entrega o dado e o `PAYMENT-RESPONSE`.
- [x] Pedido inválido recebe `400` ou `404` com código de erro estável, sem `402` e sem cobrança.
- [x] Falha da rota depois da verificação não liquida o pagamento.
- [x] `GET /catalogo` responde sem pagamento, com preço, atualização, cobertura, parâmetros (JSON Schema), rede e ativo de cada oferta e a lista de lugares.
- [x] `GET /saude` responde sem pagamento.
- [x] Dados fictícios de Florianópolis: 8 atrações em 5 tipos, 3 pontos de partida, sessões lotadas ou com poucas vagas, pares distantes, um tipo não coberto e o caso do enunciado (barco com vagas para 4 às 14h30 e às 16h; 45 minutos a partir do museu fora do pico).
- [x] Preços de atrações em centavos de real; a bilheteria mostra o preço final (base + taxa de serviço + ajuste da sessão) e a agenda, o preço base.
- [x] Toda resposta paga traz `fonte`, `atualizadoEm` e `simulado: true`.
- [x] O seller recusa iniciar se `SELLER_PAY_TO` não for um endereço válido; rede e preços não vêm de configuração.
- [x] Logs em JSON por requisição, com rota, status, duração e hash da transação; nunca payload nem assinatura.
- [x] O mesmo app roda localmente e como handler de Lambda.
- [x] Pacote `seller` na matriz do `quality` e no Dependabot, com cobertura ≥ 80%.

## Decisões de implementação

- **Framework e hospedagem** ([ADR 0005](../../docs/adr/0005-servir-o-seller-com-hono-em-lambda.md)): Hono com `@x402/hono`, `@x402/core`, `@x402/evm` e `@x402/extensions` na versão 2.33 (a 2.34 tinha menos de 7 dias na implementação e o `.npmrc` exige `min-release-age=7`; o `@x402/hono` é idêntico nas duas, e o Dependabot propõe a atualização depois do cooldown); destino Lambda com API Gateway HTTP API (deploy na Unidade 9). Dois pontos de entrada para o mesmo app: servidor local e handler de Lambda.
- **Dados** ([ADR 0006](../../docs/adr/0006-fixar-dados-do-seller-em-grade-semanal.md)): fixos no código, tipados, em grade semanal que se repete; datas calculadas a partir de "hoje" no fuso `America/Sao_Paulo`, com cobertura de hoje até 13 dias depois. "Hoje" é injetável, para os testes. Sem banco: o seller só lê.
- **Agenda:** recebe `data` ou o intervalo `de`/`ate` (até 14 dias, dentro da cobertura) e `tipo` opcional. Devolve atrações e sessões com preço base por pessoa. Não devolve vagas.
- **Bilheteria:** sempre hoje. Recebe `atracao` ou `tipo` (um dos dois) e `pessoas` opcional; com `pessoas`, só vêm as sessões com vagas suficientes. Devolve preço final e vagas. Não filtra pelo relógio: o horário relevante é o informado pelo viajante.
- **Mobilidade:** recebe `origem`, `destino` (identificadores de lugar: atração ou ponto de partida), `saida` (`HH:MM`) e `meio` opcional (`carro`, `onibus`, `a-pe`; sem ele, todos). Origem e destino devem ser diferentes. Duração vem de uma tabela por par e meio; saída de 17:00 até antes das 19:00 é pico, com acréscimo de 50% para carro e ônibus (arredondado ao minuto, meio minuto para cima); a pé não tem acréscimo e só existe na mesma zona. Cada trajeto traz duração, hora de chegada e se a chegada cai no dia seguinte; a resposta indica se a saída é de pico.
- **Preço final:** preço base + taxa de serviço de 10% + ajuste fixo por sessão (por exemplo, pôr do sol), arredondado em centavos inteiros.
- **Catálogo:** para cada oferta, rota, preço em USDC, descrição, atualização ("diária, às 6h" ou "tempo real"), cobertura (tipos, período de datas), parâmetros, rede e ativo; além da lista de lugares (id, nome, tipo). É a fonte que o agente usa para saber o que comprar. Os parâmetros são publicados como JSON Schema (draft 2020-12) gerado do mesmo schema zod que valida o pedido, com as regras de "um ou outro" em `oneOf`; o mesmo schema alimenta a extensão de descoberta do `402`.
- **Ordem do pipeline da requisição:** validação dos parâmetros → middleware x402 → rota. O middleware só liquida quando a rota responde com status < 400 e cancela a liquidação se ela falhar (confirmado no código do `@x402/hono` 2.33 e 2.34, idêntico nas duas; coberto por teste de integração).
- **x402:** `ExactEvmScheme` registrado para `eip155:84532`; preço explícito em unidades inteiras de USDC (`amount` + `asset` + domínio EIP-712 `USDC`/`2`), lido de `src/ofertas.ts`, sem conversão de dólar no SDK; o middleware entra na cadeia de cada rota, depois da validação; extensão de descoberta (bazaar) com o mesmo JSON Schema do catálogo (sem `format: date`, que o validador do bazaar não reconhece; o `pattern` cobre o formato); o cliente do facilitador usa timeout de 15 s, abaixo do limite de 29 s do API Gateway; a sincronização com o facilitador (`/supported`) começa na criação do app, e o primeiro pedido pago espera por ela; facilitador `https://x402.org/facilitator` por padrão, configurável por `FACILITATOR_URL`.
- **`payTo`:** `SELLER_PAY_TO` precisa ter checksum EIP-55 válido (ou estar todo em minúsculas) e é publicado sempre na forma com checksum.
- **Carteira de recebimento** ([ADR 0007](../../docs/adr/0007-receber-em-carteira-do-seller-fora-do-kms.md)): o seller só conhece o endereço (`SELLER_PAY_TO`); a chave é criada e guardada pela usuária, fora do projeto, e é separada da carteira do buyer.
- **Configuração:** `SELLER_PAY_TO` (obrigatória) e `FACILITATOR_URL` (opcional). Nenhuma é segredo. Rede, ativo e preços ficam no código.
- **Erros estáveis, antes de qualquer cobrança:** `400 parametros_invalidos` (formato, parâmetro ausente, desconhecido ou repetido, data inexistente, origem igual ao destino), `400 intervalo_invalido`, `400 data_fora_da_cobertura`, `404 tipo_nao_coberto` (com precedência sobre os demais), `404 atracao_inexistente`, `404 lugar_inexistente` e `404 meio_indisponivel` (meio pedido sem trajeto para o par). Facilitador fora do ar antes da rota responde `503 facilitador_indisponivel`, sem cobrança. Falha da liquidação depois da rota fica com a resposta do SDK (`402` com `PAYMENT-RESPONSE` de `success: false`, ou `502` em erro do facilitador), sem o dado.
- **Formato:** JSON com campos em português; horários `HH:MM` com o fuso declarado; datas ISO; erros como `{ erro: { codigo, mensagem } }`, com mensagem em português.
- **Logs:** uma linha JSON por requisição, com rota, status, duração e hash da transação quando houver liquidação.

## Decisões de teste

- **Unitário:** geração da grade a partir de "hoje", filtros de cada rota, cálculo do preço final, acréscimo de pico, validação de parâmetros e de configuração.
- **Integração (app inteiro, sem rede):** `402` com os campos da oferta e a extensão de descoberta; pedido inválido sem `402`; entrega do dado e do `PAYMENT-RESPONSE` com facilitador simulado (verificação e liquidação aprovadas); falha de verificação; rota que falha depois da verificação sem liquidação; catálogo e saúde sem pagamento.
- **Dados:** um teste fixa o caso do enunciado (vagas para 4 às 14h30 e às 16h; 45 minutos do museu ao barco às 14h).
- **Verificação manual documentada:** `curl` local em uma rota paga mostrando o `402` decodificado.
- A primeira compra real na Base Sepolia fica na Unidade 4, já assinada pelo KMS.

## Fora de escopo

- Deploy na AWS (Unidade 9).
- Compra real na Base Sepolia e criação das carteiras (Unidade 4).
- Venda de ingressos ou vagas que diminuem com a compra.
- Paywall HTML para pagamento humano (MetaMask), opcional do enunciado.
- Rate limiting e domínio próprio (Unidade 9, no API Gateway).

## Emenda — 2026-12-15

O facilitador padrão muda de `https://x402.org/facilitator` para `https://facilitator.payai.network`, porque o primeiro ficou sem ETH de teste para a taxa da rede e deixou compras sem confirmação ([ADR 0017](../../docs/adr/0017-liquidar-pelo-facilitador-do-payai.md)). `FACILITATOR_URL` e o resto da spec não mudam.

## Emenda — 2026-12-15 (todos os passeios de hoje em uma compra)

`GET /bilheteria/cotacoes` passa a aceitar consulta sem `atracao` nem `tipo`: devolve todas as atrações de hoje, pelo mesmo preço. Os dois juntos continuam recusados ([ADR 0014](../../docs/adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md)).
