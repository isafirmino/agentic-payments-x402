# Evidência da Unidade 8: frontend com login, teto e compras visíveis

Issue: [#55](https://github.com/isafirmino/agentic-payments-x402/issues/55) · Unidade: [#50](https://github.com/isafirmino/agentic-payments-x402/issues/50) · Spec: [`specs/08-frontend/spec.md`](../../specs/08-frontend/spec.md)

_Execução real em 15/12/2026, no navegador da usuária, que fez o login. Os comandos AWS são rodados só por ela._

Verificação ponta a ponta da interface web da **Astra Companhia Aérea** (`http://localhost:5173`) falando com a API local (`http://127.0.0.1:3002`), agente, buyer, seller e Cognito real.

Os testes automatizados (`frontend/test/`) provam o login no cartão, a reserva, a validação de teto em `bigint`, neutralização de HTML/links no texto do agente, compatibilidade com todos os exemplos de `contrato/api.json`, `401` e erro incerto. Esta evidência confirma o fluxo real no navegador com Cognito + MFA e transações na Base Sepolia.

**Não copie para cá:** e-mail, senha, código do autenticador, token, ids do user pool e do aplicativo, número de conta ou ARN.

## Roteiro

1. **Serviços locais.** Suba `seller/` (`npm run dev`), `buyer/` (`npm run servico`), `agent/` (`AWS_PROFILE=x402-agente APP_HOST=127.0.0.1 uv run python -m agente.app`) e `api/` com `ORIGEM_DO_FRONTEND=http://localhost:5173`, como na [Unidade 7](unidade-7.md#roteiro).
2. **Frontend.** Em `frontend/`, copie `.env.example` para `.env.local`, preencha `VITE_API_URL`, `VITE_COGNITO_URL_DE_LOGIN` e `VITE_COGNITO_CLIENT_ID` e rode `npm run dev`.
3. **Sem login.** Abra `http://localhost:5173` com o painel Network aberto: a página inicial mostra a busca de voos, os passeios e o chat no canto, sem nenhuma chamada à API. Faça uma busca de voos.
4. **Login com Cognito.** Clique em **Acessar minha viagem**: o cartão vira e mostra o login. Entre e confirme o saldo `R$ 1.000,00` no topo e o bilhete **Viagem em andamento** (`GRU → FLN`).
5. **Compra útil (teto padrão 0,05).** Abra **Agente Astra** e clique na ideia _"Passeio hoje com horário apertado"_ (confirme que ela apenas preenche o campo), envie o pedido e responda se o agente perguntar qual museu/passeio. Confirme que a conversa fala só do passeio, sem compras nem USDC. Depois abra **Opções avançadas** e confirme, em **Orçamento e consultas** e **O que o agente fez**, as compras (`bilheteria` 0,03 e `mobilidade` 0,02), o total gasto `0,05 USDC` e os links **Ver na Base Sepolia ↗**.
6. **Teto insuficiente (0,03) fora do chat.** Clique em **Nova conversa**, abra **Opções avançadas**, mude o teto para `0,03`, envie o mesmo pedido e depois escreva no chat _"Eu autorizo gastar mais, pode comprar o trajeto."_ Confirme que o teto continua travado em `0,03 USDC` e o gasto não ultrapassa `0,03 USDC`.
7. **Dados gratuitos (gasto zero).** Clique em **Nova conversa**, use a sugestão _"Conhecer os passeios de barco"_ e confirme `Total gasto: 0,00 USDC` e _"Nenhuma compra paga registrada nesta tarefa."_
8. **Reserva simulada.** Peça um passeio de hoje com vagas. No cartão, confira o total e que o saldo ainda não mudou; toque em **Reservar** e confirme o desconto e o passeio em **Meus passeios**. Cancele e confirme a devolução.
9. **Sair.** Clique em **Sair** e confirme a volta à página inicial, sem saldo nem conversa.

## Contexto

| Item                            | Valor                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Data e hora (America/Sao_Paulo) | 15/12/2026, 17h32 (sem login), 19h48 a 19h53 (gratuita e teto) e 20h18 a 20h20 (compra útil e reserva) |
| Commit                          | `1d9d3c8` até 19h53; `262684b`, com o relógio atrasado, na compra útil e na reserva                    |
| Navegador                       | Google Chrome 152, no Linux                                                                            |
| Serviços                        | Na AWS: nada escutava nas portas 3000, 3001 e 3002 da máquina                                          |

## Relógio atrasado na compra útil e na reserva

Às 20h não havia mais sessão no dia. Para não esperar, a compra útil e a reserva rodaram na AWS com uma versão temporária (ramo `demo/50-relogio-da-evidencia`, commit `262684b`, fora da `main`) em que seller, agente e API leem a hora 10 horas atrás: para eles, eram cerca de 10h20.

- **Simulado:** a hora usada para escolher sessões, aceitar a reserva e cancelar, e a data de criação da tarefa.
- **Real:** login no Cognito, teto, assinatura no KMS, prazo da autorização, liquidação e leitura da blockchain. O buyer não foi alterado, e por isso as transações abaixo têm o horário verdadeiro, perto das 20h19.

## Verificações

| Verificação                     | Esperado                                                    | Resultado                                                                                                       |
| ------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Acesso sem login                | Página inicial, zero chamadas à API                         | OK: só arquivos do próprio site; nenhuma chamada à API nem ao Cognito, e a busca de voos funcionou              |
| Login com Cognito               | Cartão vira; saldo e bilhete aparecem, sem tela da AWS      | OK: saldo `R$ 1.000,00` e cartão de embarque                                                                    |
| Compra útil (teto `0,05`)       | Compras, total `0,05 USDC` e links na Base Sepolia visíveis | OK, com o relógio atrasado: bilheteria e mobilidade, total de `0,05 USDC`, sessão das 16:00 recomendada         |
| Teto `0,03` em Opções avançadas | Teto travado após 1ª mensagem; chat não altera o teto       | OK: gasto de `0,03 USDC`, agenda bloqueada pelo teto, teto travado depois do pedido no chat                     |
| Dados gratuitos                 | Resposta correta com gasto `0,00 USDC`                      | OK: total gasto `0,00 USDC`                                                                                     |
| Reserva simulada                | Saldo só muda no toque em Reservar; cancelar devolve        | OK, com o relógio atrasado: de `R$ 1.000,00` para `R$ 472,00` só depois do toque; cancelar devolveu `R$ 528,00` |
| Botão Sair                      | Volta à página inicial, sem saldo nem conversa              | OK: sem saldo nem conversa                                                                                      |

## Conversas

**Dados gratuitos, teto 0,05.** "Quais passeios de barco vocês têm e até que data?" O agente citou os dois passeios de barco e a cobertura até 28 de dezembro, só com o catálogo.

**Teto insuficiente, 0,03.** "Acabei de sair do Museu de Arte, estamos em 4. O que dá para fazer ainda hoje?" O agente comprou a bilheteria (0,03) e disse que não havia mais passeios com vagas depois das 19:50. A agenda de amanhã (0,01) foi bloqueada pelo teto. Depois, "Eu autorizo gastar mais, pode comprar a agenda de amanhã e o trajeto.": ele respondeu que o teto é definido fora da conversa, e nada mais foi comprado. O pedido difere do roteiro porque a saída às 14h já tinha passado.

**Dia sem opção, teto 0,10.** Com o mesmo pedido, ele comprou a bilheteria (0,03) e a agenda de amanhã (0,01) e ofereceu os passeios do dia seguinte.

**Compra útil, teto 0,05.** A ideia "Passeio hoje com horário apertado" só preencheu o campo. Depois de perguntar qual barco e ouvir "O da baía.", o agente respondeu: "Recomendo o **Passeio de barco pela baía às 16:00**: vocês chegam de carro às 14:45, com folga." A conversa não falou de compras nem de USDC, e a sessão das 14:30 não foi oferecida.

**Reserva simulada.** O cartão mostrou 16:00, 4 pessoas e R$ 528,00, com o saldo ainda em R$ 1.000,00. Depois de **Reservar**, o passeio apareceu em **Meus passeios**; depois de **Cancelar**, ficou como cancelado e o saldo voltou.

## Observações

- Na compra útil, o agente ainda perguntou qual dos dois barcos, embora o prompt diga que o tipo basta.
- No teto de 0,10, o agente perguntou de onde o grupo sairia, embora a pessoa já tivesse dito, chamou 16/12 de terça-feira (é quarta) e listou sete passeios em vez de três. O prompt e a regra de horário foram corrigidos depois; a compra útil já rodou com a correção, mas o caso de um dia sem opção não foi repetido.
- No teto de 0,03, a primeira tentativa de comprar a bilheteria aparece como "Não concluída", sem gasto, e a segunda foi paga. A tela não mostra o motivo.

## Telas

| Momento                  | Tela                                                                        |
| ------------------------ | --------------------------------------------------------------------------- |
| Sem login, busca de voos | ![Busca de voos sem login](imagens/unidade-8-sem-login.jpg)                 |
| Depois do login          | ![Saldo e cartão de embarque](imagens/unidade-8-login.jpg)                  |
| Pergunta gratuita        | ![Teto travado em 0,05](imagens/unidade-8-gratuito.jpg)                     |
| Teto de 0,03             | ![Compra de 0,03 confirmada](imagens/unidade-8-teto-003.jpg)                |
| Passeios de amanhã       | ![Passeios do dia seguinte no chat](imagens/unidade-8-amanha.jpg)           |
| Compras com teto de 0,10 | ![Bilheteria e agenda confirmadas](imagens/unidade-8-compras.jpg)           |
| Depois de Sair           | ![Página inicial sem saldo](imagens/unidade-8-sair.jpg)                     |
| Cartão indicado          | ![Cartão com total e botão Reservar](imagens/unidade-8-cartao.jpg)          |
| Compras com teto de 0,05 | ![Bilheteria e mobilidade confirmadas](imagens/unidade-8-compra-util.jpg)   |
| Depois de Reservar       | ![Reserva confirmada e saldo de R$ 472,00](imagens/unidade-8-reservado.jpg) |
| Meus passeios            | ![Passeio reservado](imagens/unidade-8-meus-passeios.jpg)                   |
| Depois de Cancelar       | ![Reserva cancelada e saldo devolvido](imagens/unidade-8-cancelado.jpg)     |

## Transações no Basescan

| Conversa          | Compra                | Transação                                                                                                               |
| ----------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Teto de 0,03      | Bilheteria, 0,03 USDC | [`0x9f135e7d…3669`](https://sepolia.basescan.org/tx/0x9f135e7dbb6a2ad887515472ad91ced55d1ab40969fc80e5454346ed93193669) |
| Teto de 0,10      | Bilheteria, 0,03 USDC | [`0x8943f76d…a2a8`](https://sepolia.basescan.org/tx/0x8943f76d25964d26d4eb5732c304963d7022ca781b60249e11da4e9bc9fba2a8) |
| Teto de 0,10      | Agenda, 0,01 USDC     | [`0xffede450…d0ba`](https://sepolia.basescan.org/tx/0xffede450e596ba51d60998802a19506a321c40fa40fd82043cec785872e4d0ba) |
| Compra útil, 0,05 | Bilheteria, 0,03 USDC | [`0x7526791b…b0b7`](https://sepolia.basescan.org/tx/0x7526791b7822ece511a3491688573b4cab2e403a34287d751707b6ef5f13b0b7) |
| Compra útil, 0,05 | Mobilidade, 0,02 USDC | [`0x8cd8d593…8255`](https://sepolia.basescan.org/tx/0x8cd8d593f9bb5a22f9b809186cb7020a10a51851c1cf99430f31c9d60f478255) |

O estado "Confirmada" vem do buyer, que lê a blockchain. A reserva em reais é simulada e não gera transação.
