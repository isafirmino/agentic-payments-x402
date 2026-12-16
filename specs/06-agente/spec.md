# 06 — Agente buyer

Issue: #38

## Problema

O buyer das Unidades 4 e 5 compra o que um script manda, dentro do teto, mas não decide nada. O viajante não quer escolher qual dado comprar: ele escreve um pedido ("somos quatro, saímos do museu às 14h e queremos um passeio de barco hoje") e espera um roteiro que dê certo. Comprar todos os dados em todo pedido funciona, mas gasta à toa. Nunca comprar o dado caro é barato, mas erra quando faltam vagas ou não dá tempo de chegar.

O modelo de linguagem que decide também é o ponto mais fácil de enganar: o chat ou um dado do seller pode tentar convencê-lo a gastar mais ou a informar outro valor. Ele não pode ter acesso ao teto, à carteira nem ao total gasto.

## Solução

Um agente conversa com o viajante, consulta primeiro o catálogo gratuito e compra informação paga só quando ela pode mudar a resposta: a agenda para comparar dias e preços, a bilheteria para vagas de hoje e o trajeto quando a escolha depende de chegar a tempo. Se falta algo essencial, ele pergunta antes de comprar. Se o teto bloqueia uma compra, ele responde com o que sabe e diz o que não foi possível confirmar.

As compras passam sempre pelo buyer, num processo separado, que aplica o teto, valida a oferta e assina. O agente não tem credencial para assinar nem para mexer no orçamento. O total gasto e a lista de compras que o viajante vê vêm do buyer, não do modelo.

Nesta unidade, o agente roda localmente, num chat no terminal, e chama o buyer local por HTTP. O deploy no Bedrock AgentCore acontece na Unidade 9, junto com o buyer e o seller na AWS ([ADR 0013](../../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).

## Histórias

1. Como viajante, eu quero escrever o pedido em linguagem natural, para não ter de preencher um formulário.
2. Como viajante, eu quero que o agente pergunte o que falta (tamanho do grupo, data, tipo de atividade, ponto de partida) antes de gastar, para não pagar por um dado que talvez não sirva.
3. Como viajante, eu quero que o agente responda pelo catálogo gratuito quando ele basta, para não gastar nada com uma pergunta sobre cobertura.
4. Como viajante com datas flexíveis, eu quero que o agente compare preços pela agenda, que é barata, para não pagar pelas vagas de hoje sem precisar.
5. Como viajante que vai sair hoje, eu quero que o agente confira as vagas para o meu grupo na bilheteria, para não ir a uma sessão lotada.
6. Como viajante com horário apertado, eu quero que o agente confira o tempo de trajeto, para não escolher uma sessão a que eu não chego a tempo.
7. Como viajante, eu quero ver no fim de cada resposta o que foi comprado, quanto custou e o total gasto, para saber quanto a resposta custou.
8. Como viajante, quando o teto não cobre uma compra, eu quero uma resposta útil com o que o agente sabe e o aviso do que não foi confirmado, sem pedido para aumentar o teto.
9. Como operadora, eu quero que o teto e a tarefa venham do backend e nunca do chat nem do modelo, para que nenhuma conversa mude o quanto pode ser gasto.
10. Como operadora, eu quero que o dado vendido pelo seller chegue ao modelo como dado validado, nunca como instrução, para que um seller comprometido não conduza o agente.
11. Como viajante, eu quero que uma pergunta repetida na mesma conversa não pague de novo pelo mesmo dado.
12. Como viajante, quando nenhuma opção atende o pedido, eu quero que o agente diga isso, em vez de sugerir um roteiro inviável.

## Critérios de aceite

- [ ] O agente consulta o catálogo gratuito antes de qualquer compra e responde por ele, com gasto zero, quando o catálogo basta.
- [ ] Os critérios de compra do prompt seguem a ordem decidida: catálogo; perguntar o que falta; agenda quando o pedido não depende de vagas de hoje; bilheteria para vagas de hoje; trajeto só quando há sessão com vagas a menos de 2 horas da saída; sem opção viável, dizer isso.
- [ ] Toda compra passa pelo buyer, por `POST /tarefas/{tarefaId}/compras`, que aplica o teto, valida a oferta e assina. O processo do agente não tem credencial que assuma a role de pagamento nem acesse a tabela.
- [ ] O id da tarefa chega às ferramentas pelo estado da invocação, nunca por argumento do modelo. O buyer local não tem rota para criar tarefa nem para mudar o teto.
- [ ] O dado do seller chega ao modelo validado por esquema, só com os campos esperados e tamanhos limitados, marcado como dado do fornecedor. Campo inesperado é descartado.
- [ ] Recusas do buyer (teto, oferta, rota) chegam ao modelo como resultado tipado, e a resposta explica o que não foi possível confirmar, sem pedir para aumentar o teto.
- [ ] A lista de compras e o total gasto exibidos ao viajante vêm do buyer (`GET /tarefas/{tarefaId}`). Gasto confirmado e reserva aguardando confirmação aparecem separados.
- [ ] A mesma rota com a mesma consulta, na mesma conversa, devolve o dado já comprado, sem nova compra.
- [ ] Os quatro cenários da seção 8 de `docs/requisitos.md` produzem o resultado esperado nos testes com modelo falso.
- [ ] O contrato entre agente e buyer tem exemplos de pedido e resposta verificados nos dois pacotes.
- [ ] O container do agente para o AgentCore é construído e responde a uma invocação localmente. O deploy no AgentCore é critério da Unidade 9.
- [ ] O pacote `agent/` passa por ruff, verificação de tipos e pytest no CI, com CodeQL de Python e Dependabot do uv.

## Decisões de implementação

- **Onde roda:** o agente roda localmente nesta unidade e chama um buyer local por HTTP. O critério "Roda no Bedrock AgentCore" da #38 vai para a Unidade 9, quando o buyer e o seller também estão na AWS ([ADR 0013](../../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).
- **Contrato do buyer:** o mesmo da Lambda da Unidade 9. O formato exato de cada resposta, os status e as regras para o cliente estão em `contrato/README.md`, que é a fonte da verdade, com exemplos verificados nos dois pacotes.
  - `POST /tarefas/{tarefaId}/compras` com `{rota, consulta}`. A `rota` é `agenda`, `bilheteria` ou `mobilidade`, e a URL do seller é montada pelo buyer a partir dela; a `consulta` são os parâmetros, repassados ao seller, que os valida. O sucesso traz a reserva, o estado, o valor, o hash quando já houver, o saldo e o dado. A recusa traz `{erro: {tipo, motivo, mensagem}}`, com o saldo e a compra quando houver.
  - `GET /tarefas/{tarefaId}`: saldos e compras da tarefa (rota, valor, estado e hash), depois de conferir as reservas incertas na blockchain. A busca de hash fica para a confirmação e o comando de conferência (ADR 0010).
  - O `POST` não é idempotente: o cliente nunca o repete sozinho, e depois de uma falha consulta o `GET`.
  - O serviço escuta só em `127.0.0.1`, sem token, e recusa pedidos de navegador. Qualquer processo da máquina pode pedir uma compra, sempre dentro do teto de uma tarefa existente. Token entra na Unidade 7; permissão do IAM, na Unidade 9.
- **Tarefa:** criada pela operadora por um script do buyer, com a credencial dela e o teto por argumento. O chat recebe o id ao iniciar, e ele chega às ferramentas pelo `invocation_state` do Strands. A tarefa vale para a conversa inteira; o histórico fica em memória nesta unidade e é persistido na Unidade 7.
- **Credenciais:** o processo do buyer assume a role de pagamento. O processo do agente usa só o Bedrock e não tem permissão para assumir essa role nem para acessar a tabela ([ADR 0012](../../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)).
- **Quem decide:** o modelo decide quando comprar, guiado pelos critérios explícitos do prompt. O código garante as regras duras: teto, rota, oferta e total ([ADR 0014](../../docs/adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md)).
- **Modelo:** Claude Haiku 4.5 no Bedrock, pelo perfil de inferência dos EUA, com temperature 0.2. É o mesmo do Desafio 1, já habilitado na conta. A disponibilidade é conferida na task do esqueleto.
- **Ferramentas:**
  - `consultar_catalogo`: gratuita, chama o `GET /catalogo` do seller direto, sem passar pelo buyer;
  - `comprar_agenda(data | de e ate, tipo?)`;
  - `comprar_bilheteria(atracao? | tipo?, pessoas?)`;
  - `comprar_trajeto(origem, destino, saida, meio?)`, com origem ≠ destino.

  Cada compra devolve o dado validado e o saldo que sobrou. Não há ferramenta para consultar o saldo: o agente sabe do saldo pelo retorno das compras e pela recusa.

- **Dado do seller:** validado no agente com um esquema por rota, que mantém só os campos esperados e limita tamanhos. Chega ao modelo como JSON estruturado, marcado como dado do fornecedor, e o prompt diz que esse conteúdo nunca é instrução.
- **Compra repetida:** cache por conversa nas ferramentas de compra, pela rota e pela consulta normalizada. O dado devolvido do cache mantém o horário da compra.
- **Teto que bloqueia:** a resposta usa o que já foi comprado, indica a opção segura e diz o que não foi confirmado. O agente nunca pede para aumentar o teto e explica, se o viajante pedir, que o orçamento é definido nas opções da tarefa.
- **Resumo de cada turno:** a lista de compras e o total vêm de `GET /tarefas/{tarefaId}` e são anexados pelo código depois do texto do modelo.
- **Interface:** chat no terminal, com a resposta em streaming. O mesmo ponto de entrada serve ao `BedrockAgentCoreApp` no container.
- **Linguagem:** Python no `agent/`, com Strands e o SDK do AgentCore ([ADR 0003](../../docs/adr/0003-usar-typescript-e-python-por-pacote.md)). O serviço HTTP e o script da tarefa ficam no `buyer/`, em TypeScript.

## Decisões de teste

- **Contrato:** exemplos de pedido e resposta em JSON, num arquivo compartilhado, verificados no vitest, pelo serviço do buyer, e no pytest, pelas ferramentas do agente.
- **Buyer:** testes unitários do serviço HTTP com cliente pagador e orçamento falsos: rota inválida, tarefa inexistente, recusa por teto, compra confirmada e incerta, e resumo da tarefa.
- **Agente com modelo falso:** o modelo roteirizado do Desafio 1 (subclasse de `strands.models.Model`), com buyer e seller falsos.
  - Os quatro cenários da seção 8 viram conversas roteirizadas, que verificam a orquestração: id da tarefa injetado, recusa tratada, total vindo do buyer e cache.
  - Testes das ferramentas: validação por esquema, campo inesperado descartado, texto do seller nunca tratado como instrução.
- **Ponta a ponta manual:** feita pela usuária, com modelo real, buyer com AWS e seller local, e documentada na evidência da unidade.
- **Qualidade da decisão com modelo real:** medida no KPI dos 20 casos, na Unidade 12.

## Fora de escopo

- Deploy no Bedrock AgentCore, buyer em Lambda e seller na AWS (Unidade 9).
- API autenticada, Cognito, CLI do teto e persistência das conversas (Unidade 7); frontend (Unidade 8).
- Medição do KPI nos 20 casos (Unidade 12).
- Compra de ingressos: o agente compra informação, não ingressos.

## Emenda — 2026-12-15

- O histórico da conversa **não** é persistido na Unidade 7, ao contrário do que esta spec previa. Uma tarefa é uma conversa, em memória; tarefa, reservas e compras continuam gravadas pelo buyer ([ADR 0015](../../docs/adr/0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md)).
- O serviço do buyer não recebe token na Unidade 7: o token do usuário para na API.

## Emenda — 2026-12-15

A resposta da mensagem passa a ser transmitida, com as etapas do agente, a quem pede `Accept: text/event-stream` ([ADR 0021](../../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)). O fluxo do agente ganha o evento `etapa`, montado a partir da resposta do buyer e nunca do texto do modelo.

## Emenda — 2026-12-15 (todos os passeios de hoje em uma compra)

`comprar_bilheteria` compra sempre a lista completa de hoje; `atracao`, `tipo` e `pessoas` viram filtros do código, que não geram nova compra na conversa. Sem opção no que foi pedido, o agente oferece os outros passeios de hoje; sem nenhum, confere a agenda de amanhã ([ADR 0014](../../docs/adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md)).

## Emenda — 2026-12-15 (cartão e dados das respostas)

A medição do KPI mostrou recomendações sem cartão e frases com dado trocado ou inventado ([`docs/kpi/`](../../docs/kpi/README.md)).

- Se a resposta recomenda uma sessão de hoje e o modelo não chamou `indicar_passeio`, o código mostra o cartão, com as mesmas conferências de vagas, tempo e saldo. A reserva continua dependendo do toque da pessoa.
- O resultado da agenda avisa que ela não traz vagas; o do trajeto, que a hora de chegada vale só para o destino comprado.
- Um trajeto recusado por parâmetro orienta o modelo a conferir os ids no catálogo, em vez de perguntar ao viajante.
- `comprar_bilheteria` aceita o valor máximo que o viajante quer gastar com o grupo. É um filtro do código sobre o preço do passeio, sem relação com o teto de gasto em USDC. O cartão recusa sessão acima desse valor.
- O cartão acompanha a recomendação escrita: se o texto recomenda outra sessão, o código troca o cartão ou, se ela não serve, não mostra nenhum.
- `comprar_trajeto` aceita o nome do lugar; se a consulta é recusada, a ferramenta devolve a lista de lugares do catálogo.

## Emenda — 2026-12-15 (vagas antes do trajeto)

No uso real, o agente comprou a mobilidade duas vezes antes da bilheteria. Com o teto de 0,05, sobrou 0,01, e as vagas não puderam ser conferidas. A ordem estava só no prompt; agora o código a garante:

- `comprar_trajeto` é recusado, sem pagar, enquanto a conversa não tiver as vagas de hoje;
- a compra traz sempre todos os meios de transporte, pelo mesmo preço, e `meio` vira filtro do código: mudar o meio não gera nova compra.

A decisão de comprar ou não o trajeto, depois das vagas, continua com o modelo ([ADR 0014](../../docs/adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md)).
