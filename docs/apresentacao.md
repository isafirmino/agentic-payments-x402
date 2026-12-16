# Apresentação: 6 minutos

Dados de passeios fictícios e USDC de teste na Base Sepolia.

## Antes de começar

- Deixe abertos: o site já com login, a transação de uma compra no Basescan e as [capturas do plano B](#plano-b).
- Confira que a carteira tem USDC de teste (cada demo gasta até 0,05) e que o teto está em 0,05.
- Feche e-mails, terminais e o console da AWS.
- Escolha o pedido pela hora:

| Hora de Brasília | Pedido                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------- |
| Antes das 14h    | "Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje." |
| Das 14h às 15h30 | O mesmo, trocando por uma saída alguns minutos à frente                                     |
| Depois disso     | Use o plano B: pode não haver mais barco a que dê tempo de chegar                           |

Evite pedir museu ou trilha sem dizer qual: o agente costuma perguntar em vez de recomendar. Se ele perguntar qual barco, responda "o da baía".

## 1. Problema (1 minuto)

> Quem está viajando precisa decidir rápido: que passeio cabe no meu dia, no meu grupo e no meu bolso?
>
> A informação barata é a agenda. Ela mostra horários e preços, mas não diz se há vagas nem se dá tempo de chegar.
>
> Meu indicador é a porcentagem de roteiros que dão certo: do tipo pedido, com vaga, dentro do orçamento e com tempo de chegar. Decidindo só pela agenda, **44%** dão certo.

## 2. Solução (2 minutos)

> Criei um agente dentro do site de uma companhia aérea fictícia. Ele conversa com a pessoa e decide que informação vale a pena comprar.
>
> São três fornecedores pagos: a agenda custa 0,01; a bilheteria, com vagas de agora, 0,03; e o tempo de trajeto, 0,02.
>
> Um exemplo: quatro pessoas saem do museu às 14h e querem um barco hoje. A bilheteria mostra vagas às 14:30 e às 16:00. O trajeto mostra que elas chegam às 14:45. Então a resposta certa é 16:00. Para comparar preços da semana que vem, ele compra só a agenda.
>
> O pagamento usa x402: o fornecedor responde "402, pagamento necessário", com o preço. O agente pede a compra, mas não tem a chave da carteira. Outro serviço confere o fornecedor, o valor e o teto, reserva o dinheiro e só então pede a assinatura ao KMS. Escrever "pode gastar mais" no chat não muda o teto.

Mostre o [diagrama do README](../README.md#1-arquitetura) enquanto fala do pagamento.

## 3. Resultado (3 minutos)

**Demo na AWS (1 min 30 s):**

1. Envie o pedido. Enquanto ele trabalha: "seller, comprador e agente estão na AWS; só a tela roda aqui."
2. Leia a recomendação e mostre o cartão. "O dinheiro do passeio é simulado, e só sai quando a pessoa toca em Reservar."
3. Abra **Opções avançadas**: teto, total gasto e as compras. Abra **Ver na Base Sepolia**.

**Números (1 min 30 s):**

| Estratégia, nos mesmos 20 casos | Roteiros que dão certo | Gasto por rodada, em USDC de teste |
| ------------------------------- | ---------------------- | ---------------------------------- |
| Só agenda                       | 44%                    | 0,20                               |
| **Agente**                      | **85%**                | **0,61**                           |
| Sempre tudo                     | 100%                   | 1,22                               |

> Medi com 20 casos simulados, em três rodadas. Dezoito contam para o indicador, porque dois são só perguntas sobre o catálogo.
>
> O agente foi de 44% para **85%**: 41 pontos a mais, gastando metade de quem compra tudo. O que fez diferença foi comprar a bilheteria e o trajeto só quando o pedido precisava.
>
> Comprar tudo acerta 100%, mas custa o dobro. O agente ainda erra: às vezes pergunta em vez de recomendar.
>
> Na simulação com dinheiro real, o fornecedor da bilheteria perde US$ 2,20 com 100 consultas por mês e ganha US$ 265,73 com 10 mil.

## 4. Perguntas (1 minuto)

| Pergunta                                       | Resposta curta                                                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Por que pagar, se o site do passeio já mostra? | Para uma pessoa, muitas vezes não precisa. Serve para um agente consultar muitos fornecedores sem cadastro nem contrato em cada um.                |
| O agente compra o passeio?                     | Não sozinho. Ele compra a informação; o passeio é uma reserva simulada que a pessoa confirma.                                                      |
| O modelo pode gastar demais?                   | Não. O teto é aplicado fora dele, antes da assinatura, até com compras simultâneas.                                                                |
| Onde está a chave?                             | No KMS, de onde nunca sai. Só o serviço de compra pode assinar.                                                                                    |
| O pagamento da medição foi real?               | Não. Os 20 casos usam pagamento simulado com os preços reais das rotas. As compras na blockchain estão nas evidências.                             |
| Por que não acerta 100%?                       | O modelo varia e às vezes pergunta demais. Uma vez em 60 respostas, recomendou um horário em que não dava tempo; o cartão de reserva não apareceu. |

## Plano B

Se a demo falhar por mais de 20 segundos, diga "vou mostrar a execução gravada" e siga esta ordem:

| Ordem | Tela                                                           | O que dizer                                     |
| ----- | -------------------------------------------------------------- | ----------------------------------------------- |
| 1     | [Site depois do login](evidencias/imagens/unidade-8-login.jpg) | A pessoa entra por convite e tem saldo fictício |
| 2     | [Cartão indicado](evidencias/imagens/unidade-8-cartao.jpg)     | Barco das 16:00, para quatro pessoas            |
| 3     | [Compras](evidencias/imagens/unidade-8-compra-util.jpg)        | Bilheteria e trajeto, 0,05 no total             |
| 4     | [Reserva feita](evidencias/imagens/unidade-8-reservado.jpg)    | O saldo só muda depois do toque                 |
| 5     | [Teto de 0,03](evidencias/imagens/unidade-8-teto-003.jpg)      | Com teto menor, a segunda compra é bloqueada    |

As telas 2 a 4 foram feitas à noite, com o relógio dos serviços atrasado em 10 horas para haver passeio. **Diga isso se usar essas telas.** Os pagamentos delas são reais, na rede de teste: [bilheteria](https://sepolia.basescan.org/tx/0x7526791b7822ece511a3491688573b4cab2e403a34287d751707b6ef5f13b0b7) e [trajeto](https://sepolia.basescan.org/tx/0x8cd8d593f9bb5a22f9b809186cb7020a10a51851c1cf99430f31c9d60f478255).

Deixe as cinco imagens abertas em abas, para não depender da internet.
