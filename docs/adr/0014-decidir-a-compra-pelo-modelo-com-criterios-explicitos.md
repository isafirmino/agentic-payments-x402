# 0014 — Decidir a compra pelo modelo, com critérios explícitos e total pelo código

Status: aceita

Data: 2026-12-14

## Contexto

O enunciado pede que o agente decida se vale a pena comprar uma informação. O KPI (ADR 0002) compara o agente com duas estratégias fixas: "só agenda", que nunca paga o dado caro, e "sempre tudo", que compra os três dados em todo pedido. Se o agente seguir regras fixas no código, ele vira uma terceira estratégia fixa, e a apresentação perde o ponto. Se decidir sem critério, o resultado varia de um pedido a outro e é difícil de explicar.

O modelo também é a parte mais fácil de enganar: o chat ou um dado do seller pode tentar levá-lo a comprar de novo, a pedir mais teto ou a informar outro total.

## Decisão

- O modelo decide quando comprar, guiado por critérios explícitos no prompt, nesta ordem:
  1. catálogo gratuito primeiro;
  2. perguntar antes de comprar se faltar algo essencial (grupo, data, tipo e, se houver horário, ponto de partida);
  3. agenda quando o pedido não depende de vagas de hoje;
  4. bilheteria para vagas de hoje, sem comprar a agenda junto;
  5. trajeto só quando há sessão com vagas a menos de 2 horas da saída. Duas horas cobrem o pior trajeto dos dados, com pico;
  6. sem opção viável, dizer isso.
- O código garante o que é dinheiro ou segurança:
  - teto, rota e oferta, no buyer;
  - o dado do seller validado por esquema antes de chegar ao modelo;
  - cache por conversa, para a mesma consulta não ser paga duas vezes;
  - lista de compras e total gasto lidos do buyer e anexados à resposta.
- Quando o teto bloqueia uma compra, o agente responde com o que sabe, indica a opção segura e diz o que não foi confirmado. Ele nunca pede para aumentar o teto.

## Alternativas consideradas

- **Regras fixas no código e o modelo só para extrair o pedido e redigir:** previsível, mas deixa de ser o agente decidindo, que é o que o enunciado avalia.
- **O modelo decidindo só pelas descrições das ferramentas:** menos texto no prompt, mas as decisões variam e não reproduzem os cenários da seção 8 de forma confiável.
- **O modelo somando o total gasto:** pode errar a soma ou ser induzido a informar outro valor.
- **Evitar compra repetida só pelo prompt:** depende de o modelo obedecer, e repetir custa dinheiro de verdade.

## Consequências

- Os cenários da seção 8 viram testes com modelo falso, que verificam a orquestração. A qualidade da decisão com o modelo real é medida no KPI da Unidade 12.
- Se o KPI mostrar decisões ruins, o ajuste é no prompt ou no modelo, sem mudar o código que protege o dinheiro.
- O limite de 2 horas depende dos dados do seller (ADR 0006). Se a grade de trajetos mudar, o limite é revisto.

## Emenda — 2026-12-15

Na execução real, o modelo comprou certo, mas errou ao comparar a chegada com o início da sessão, mesmo com a regra no prompt. O código passa a calcular, no resultado do `comprar_trajeto`, a partir de que horas uma sessão serve para aquele destino: pela chegada, ou com 2 horas de folga quando o trajeto não foi comprado. A decisão de comprar continua com o modelo. O limite de 2 horas fica agora em dois lugares, no prompt e em `agent/agente/horario.py`, e os dois mudam juntos.

## Emenda — 2026-12-15 (resposta para o passageiro)

No uso real, o modelo listou uma sessão que já tinha passado, chamou de "apertada" a que começava na hora da saída e ofereceu confirmar o trajeto em vez de confirmar. O código passa a tratar também o resultado da bilheteria:

- conta a partir da saída ou da hora atual, a que for mais tarde;
- retira as sessões que já começaram e as que começam até a hora da saída, informada pelo modelo em um parâmetro que não vai para o fornecedor;
- diz, em `regraDeHorario`, se a próxima sessão está a menos de 2 horas da saída e pede o trajeto antes da resposta. A compra continua sendo uma chamada do modelo, dentro do teto.

O dado retirado não é comprado de novo se a saída mudar: o resultado completo fica na conversa. A reutilização vale só para o mesmo dia: vagas de ontem não servem hoje.

O total gasto deixa de ser anexado à conversa do frontend e fica em **Opções avançadas**. Na CLI, ele continua logo após a resposta. O texto do agente fala só do passeio, sem compras nem tentativas.

## Emenda — 2026-12-15 (todos os passeios de hoje em uma compra)

No uso real, a bilheteria comprada só para city tour gastou 0,03 do teto de 0,05, e o agente não pôde conferir os outros passeios quando a pessoa perguntou o que mais dava para fazer. Agora:

- a bilheteria aceita consulta sem `atracao` nem `tipo`, pelo mesmo preço, e traz todas as atrações de hoje;
- o agente compra sempre a lista completa, e o código filtra por tipo, atração e grupo. Mudar de ideia na mesma conversa não gasta de novo;
- se o pedido não tem sessão que dê tempo, o resultado já traz os outros passeios de hoje. Se não há nenhum, a regra manda conferir a agenda de amanhã (0,01).

Com o teto de 0,05, bilheteria e trajeto gastam tudo: se o trajeto mostrar que não dá tempo, a agenda de amanhã é recusada pelo teto.
