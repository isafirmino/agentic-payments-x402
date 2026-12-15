# Evidência da Unidade 8: frontend com login, teto e compras visíveis

Issue: [#55](https://github.com/isafirmino/agentic-payments-x402/issues/55) · Unidade: [#50](https://github.com/isafirmino/agentic-payments-x402/issues/50) · Spec: [`specs/08-frontend/spec.md`](../../specs/08-frontend/spec.md)

_Execução real a preencher pela usuária. Os comandos AWS são rodados só por ela._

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

| Item                            | Valor         |
| ------------------------------- | ------------- |
| Data e hora (America/Sao_Paulo) | _a preencher_ |
| Commit                          | _a preencher_ |
| Navegador                       | _a preencher_ |

## Verificações

| Verificação                     | Esperado                                                    | Resultado     |
| ------------------------------- | ----------------------------------------------------------- | ------------- |
| Acesso sem login                | Página inicial, zero chamadas à API                         | _a preencher_ |
| Login com Cognito               | Cartão vira; saldo e bilhete aparecem, sem tela da AWS      | _a preencher_ |
| Compra útil (teto `0,05`)       | Compras, total `0,05 USDC` e links na Base Sepolia visíveis | _a preencher_ |
| Teto `0,03` em Opções avançadas | Teto travado após 1ª mensagem; chat não altera o teto       | _a preencher_ |
| Dados gratuitos                 | Resposta correta com gasto `0,00 USDC`                      | _a preencher_ |
| Reserva simulada                | Saldo só muda no toque em Reservar; cancelar devolve        | _a preencher_ |
| Botão Sair                      | Volta à página inicial, sem saldo nem conversa              | _a preencher_ |

## Transações no Basescan

_A preencher._
