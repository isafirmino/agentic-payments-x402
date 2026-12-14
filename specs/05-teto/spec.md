# 05 — Orçamento por tarefa

Issue: #32

## Problema

O buyer da Unidade 4 paga qualquer oferta válida, até o maior preço do catálogo, sem limite por tarefa. Um agente que decide sozinho quando comprar, ou um chat que tenta convencê-lo a gastar mais, poderia esvaziar a carteira. O enunciado exige um teto definido antes da execução, controlado só pelo backend, que bloqueie a compra antes da assinatura, inclusive com compras simultâneas.

Depois de assinar, o resultado de um pagamento nem sempre é claro: o seller pode responder erro e liquidar a autorização mesmo assim, ou dizer que liquidou sem ter liquidado. Liberar ou confirmar com base só na palavra do seller deixaria o teto furado ou o registro de gastos errado.

## Solução

Cada compra pertence a uma tarefa, criada antes da execução com um teto entre 0 e 1,00 USDC de teste ([ADR 0001](../../docs/adr/0001-limitar-teto-a-um-usdc-por-tarefa.md)), padrão 0,05. O teto nunca muda depois da criação. Antes de assinar, o buyer confere que o valor é exatamente o preço da rota e reserva esse valor de forma atômica: a reserva só acontece se o saldo disponível (teto − gastos confirmados − reservas pendentes) cobrir o valor. Sem reserva, não há assinatura.

Depois de assinar, só a blockchain confirma um gasto. O buyer consulta o contrato USDC para saber se a autorização foi usada: se foi, a reserva vira gasto confirmado, com o hash da transação lido da própria blockchain; se o prazo da autorização passou e ela não foi usada, a reserva é liberada. Enquanto não há prova, a reserva fica incerta e continua contando contra o saldo.

## Histórias

1. Como operadora, eu quero criar uma tarefa com um teto antes da execução, para limitar quanto o agente pode gastar nela.
2. Como operadora, eu quero que o teto padrão seja 0,05, que zero desative as compras e que valores acima de 1,00 sejam recusados, para que um erro de digitação não esvazie a carteira.
3. Como operadora, eu quero que o teto não possa ser alterado depois da criação, nem pelo caminho de pagamento, para que mensagens do chat e argumentos do modelo nunca aumentem o limite.
4. Como buyer, eu quero recusar uma oferta cujo valor não seja exatamente o preço da rota, para que um seller adulterado não cobre mais por uma consulta barata.
5. Como buyer, eu quero reservar o valor antes de assinar, só se o saldo disponível cobrir, para nunca assinar um pagamento fora do teto.
6. Como buyer, eu quero que compras simultâneas na mesma tarefa nunca somem mais que o teto, para que a concorrência não fure o limite.
7. Como buyer, eu quero saber por que uma compra foi recusada (compras desativadas, saldo insuficiente, tarefa inexistente), para que o agente explique isso ao viajante.
8. Como buyer, eu quero liberar a reserva na hora quando a compra falha antes da assinatura, para não desperdiçar saldo.
9. Como buyer, eu quero que só a blockchain confirme um gasto, com o hash lido dela, para que o seller não consiga registrar um gasto que não houve nem esconder um que houve.
10. Como buyer, eu quero que uma reserva incerta seja conferida depois do prazo da autorização e liberada se não foi usada, para recuperar o saldo sem correr o risco de estourar o teto.
11. Como avaliadora, eu quero ver, numa execução real com teto 0,03, a bilheteria (0,03) comprada e a mobilidade (0,02) bloqueada antes da assinatura, sem `Sign` no CloudTrail, para conferir que o teto funciona.

## Critérios de aceite

- [ ] Tarefa criada com teto de 0 a 1,00 USDC de teste, padrão 0,05; entrada decimal com ponto ou vírgula e até 6 casas; valor negativo, notação científica, mais de 6 casas ou acima de 1,00 é recusado.
- [ ] O teto é imutável: nenhuma operação do buyer o altera, e a role de pagamento não tem permissão de IAM para escrevê-lo nem para criar tarefas.
- [ ] Saldo disponível = teto − gastos confirmados − reservas pendentes ou incertas.
- [ ] Antes de assinar, o buyer valida rede, ativo, destinatário e valor igual ao preço da rota; o preço esperado vem de uma tabela do buyer, com teste de consistência contra o catálogo do seller.
- [ ] A reserva é atômica e só acontece se o saldo disponível cobrir o valor; sem reserva, o KMS não é chamado.
- [ ] Recusas distintas e tipadas: compras desativadas (teto 0), saldo insuficiente e tarefa inexistente.
- [ ] Nenhum caminho do buyer assina sem tarefa e reserva.
- [ ] Falha antes da assinatura libera a reserva na hora.
- [ ] Depois da assinatura, a reserva só vira gasto confirmado com `authorizationState` verdadeiro no contrato USDC; o hash vem do log `AuthorizationUsed` da blockchain, nunca do seller.
- [ ] Reserva sem prova fica incerta e é conferida depois de `validBefore` + 60 s: usada vira gasto confirmado; não usada é liberada; falha na consulta nunca libera.
- [ ] Com teto 0,03, depois de gastar 0,03, a consulta de 0,02 é bloqueada antes da assinatura.
- [ ] Compras simultâneas na mesma tarefa não ultrapassam o teto, com teste no DynamoDB Local rodando no CI.
- [ ] Execução real registrada em `docs/evidencias/unidade-5.md`: compra autorizada e compra bloqueada com teto 0,03, sem `Sign` da compra bloqueada no CloudTrail.

## Decisões de implementação

- **Armazenamento** ([ADR 0011](../../docs/adr/0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md)): uma tabela DynamoDB criada no CDK nesta unidade, na stack `AgenticPayments`, em `us-east-1`.
  - Modo sob demanda, `RemovalPolicy.DESTROY` e TTL de 90 dias. Sem point-in-time recovery, com a justificativa registrada no cdk-nag: são dados de teste, e a evidência fica no repositório.
  - O item da tarefa guarda o teto, os saldos (`disponivel`, `reservado`, `gastoConfirmado`), o dono (`usuarioId`) e a data de criação. Cada reserva é um item da mesma tarefa, com rota, valor, estado, `nonce`, `validBefore` e hash.
  - `usuarioId` é `local` nesta unidade; na Unidade 7 passa a vir do token validado.
  - Reservar é uma transação que diminui `disponivel` só se ele cobrir o valor e cria o item da reserva. Confirmar e liberar também são transações, que só mudam reservas pendentes ou incertas.
- **Permissões:**
  - a tarefa é criada pela credencial da operadora, no papel do backend; na Unidade 7, pela API;
  - a role de pagamento só lê a tarefa e escreve os campos de saldo e os itens de reserva, nunca o `teto` nem o `usuarioId`. A restrição é por IAM, com a condição `dynamodb:Attributes`.
- **Teto:** a entrada é texto decimal, convertida para unidades inteiras de USDC (6 casas). A mesma função serve para o script, a CLI (Unidade 7) e o frontend (Unidade 8), sempre validada no backend.
- **Preço por rota:** tabela fixa no buyer (agenda 10000, bilheteria 30000, mobilidade 20000 unidades), que substitui o limite pelo maior preço do catálogo da Unidade 4.
- **Ciclo da reserva** ([ADR 0010](../../docs/adr/0010-confirmar-gastos-so-pela-blockchain.md)):
  - a validação roda antes da reserva, e a reserva é o último passo antes de assinar;
  - estados: pendente → confirmada, liberada ou incerta; incerta → confirmada ou liberada;
  - falha antes da assinatura (oferta recusada, saldo insuficiente, KMS negado) libera na hora;
  - com o `PAYMENT-RESPONSE` de sucesso, o buyer consulta `authorizationState(carteira, nonce)` na hora: verdadeiro confirma; falso deixa incerta;
  - sem sucesso declarado (erro de rede, `402` depois de pagar, resposta sem `PAYMENT-RESPONSE`), a reserva fica incerta;
  - reservas incertas da tarefa são conferidas antes de cada nova reserva, no resumo da tarefa e por comando manual, só depois de `validBefore` + 60 s;
  - o hash de um gasto confirmado vem do log `AuthorizationUsed(carteira, nonce)`, buscado na janela entre a assinatura e o `validBefore`. Se a busca falhar, o gasto fica confirmado com o hash pendente, preenchido numa conferência seguinte.
- **RPC:** público, `https://sepolia.base.org`, como padrão no código; `BASE_SEPOLIA_RPC_URL` (só `https`) troca o nó. Só leituras (`eth_call`, `eth_getLogs`), sem custo de gás.
- **Compra repetida:** comprar a mesma rota de novo na mesma tarefa é permitido; evitar repetição é decisão do agente (Unidade 6).
- **Scripts:** `npm run comprar` passa a criar uma tarefa com o teto padrão e comprar a agenda dentro dela. Um script novo recebe o teto como argumento, compra a bilheteria e tenta a mobilidade, para a evidência.

## Decisões de teste

- **Unitário (sem AWS nem rede):**
  - leitura do teto: formatos aceitos e recusados, limite de 1,00 e zero;
  - tabela de preços e recusa de valor diferente do preço da rota;
  - ciclo da reserva com repositório e blockchain simulados: cada transição de estado, falha antes da assinatura, sucesso declarado com `authorizationState` falso, conferência antes e depois do prazo, falha de RPC que nunca libera, hash pendente.
- **Integração no DynamoDB Local, no CI:** criação da tarefa, reserva atômica, motivos de recusa, confirmação e liberação idempotentes, e compras simultâneas que não passam do teto.
- **Consistência:** os preços do buyer batem com o catálogo do seller.
- **Infra:** a tabela tem as configurações decididas; a role de pagamento recebe só as ações permitidas; o cdk-nag sintetiza sem achados pendentes.
- **Fluxo completo:** com seller, KMS, tabela e blockchain simulados, teto 0,03 compra a bilheteria e bloqueia a mobilidade sem chamar o KMS.
- **Verificação manual documentada:** deploy da tabela e execução real com teto 0,03, pela usuária; o CloudTrail mostra um único `Sign`.
- O CI nunca toca a AWS nem a blockchain.

## Fora de escopo

- O agente e a decisão de quando comprar (Unidade 6); a tentativa de alterar o teto pelo chat é testada quando houver chat.
- CLI do teto, API e Cognito (Unidade 7); "Opções avançadas" no frontend (Unidade 8).
- Buyer em Lambda e job agendado de conferência (Unidade 9).
- Preço por rota lido do catálogo do seller em tempo de execução.
- RPC pago ou com chave de API.

## Emenda — 2026-12-14

Na #33, a restrição por `dynamodb:Attributes` foi revertida ([ADR 0012](../../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). As condições do DynamoDB não limitam valores, a role precisa escrever `disponivel`, e ela já tem `kms:Sign`, que assina sem ver o conteúdo.

O critério "O teto é imutável: nenhuma operação do buyer o altera, e a role de pagamento não tem permissão de IAM para escrevê-lo nem para criar tarefas" passa a ser: "O teto é imutável: nenhuma operação do buyer o escreve depois da criação, e uma tarefa cujo saldo, reservas e gastos não somam o teto é recusada". A decisão "a restrição é por IAM" e o teste dos "atributos permitidos" deixam de valer. No lugar:

- a role de pagamento só tem `GetItem`, `Query` e `UpdateItem` na tabela do orçamento, sem `PutItem`, `DeleteItem`, `Scan` nem administração. Com `UpdateItem` ela ainda consegue criar e reescrever itens; isso não muda o modelo de ameaça;
- toda escrita do buyer na tabela leva condição de existência, para não criar item por engano;
- o teto é imutável pelo código, com teste, e cada leitura confere `disponivel + reservado + gastoConfirmado = teto`, recusando a tarefa inconsistente;
- a proteção contra o chat e o modelo é a fronteira entre agente e buyer: é requisito da Unidade 6 que o agente rode sem credencial que assuma a role de pagamento ou acesse a tabela;
- a seção 5 do README recomenda manter pouco USDC na carteira.

Na #35, para recuperar o saldo de um processo que caiu entre a reserva e a assinatura, entra a transição `pendente` sem `nonce` → `liberada` pela conferência. Ela só vale com a reserva ainda sem `nonce` no momento da escrita e com idade mínima, porque o `nonce` é gravado antes do `kms:Sign`.

Na #36, duas precisões sobre a blockchain, sem mudar o critério de que o gasto só é confirmado por ela:

- o hash declarado pelo seller entra só como candidato. Ele é aceito apenas se o recibo dessa transação, lido do RPC, estiver com sucesso e tiver o log `AuthorizationUsed(carteira, nonce)` emitido pelo contrato USDC. Caso contrário, o hash é buscado nos logs. A confirmação continua dependendo só de `authorizationState`;
- além de `eth_call` e `eth_getLogs`, o buyer usa `eth_getTransactionReceipt` (conferir o candidato) e `eth_getBlockByNumber` (converter a janela de tempo em blocos). Todas são leituras. O RPC público limita o `eth_getLogs` a 200 blocos por chamada, e a Base Sepolia fecha um bloco a cada 0,2 s (medido em 2026-12-14). Por isso a busca é feita em faixas de 200 blocos e a janela é limitada a 20 faixas;
- liberar uma reserva usa o tempo da blockchain, não o do relógio local (emenda do ADR 0010).
