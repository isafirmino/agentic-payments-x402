# 0022 — Reservar passeio simulado com saldo em reais e confirmação do passageiro

Status: aceita

Data: 2026-12-15

## Contexto

O agente compra informação via x402 e recomenda um passeio, mas a história parava na recomendação. A usuária quer um uso mais próximo do real: a pessoa entra, vê um saldo, e só esse saldo paga os passeios. Ela decidiu que o saldo é fictício, em reais, separado do USDC das consultas, e que a pessoa confirma antes de o valor ser descontado.

## Decisão

- Cada pessoa tem saldo fictício inicial de R$ 1.000,00 e suas reservas em um único item da tabela existente (`PASSAGEIRO#<sub>`), com número de versão. Cada mudança é uma escrita condicional à versão lida: duas reservas ao mesmo tempo não passam do saldo.
- O agente só **indica**. A ferramenta `indicar_passeio` recebe atração, horário e pessoas; nome, vagas e preço vêm da bilheteria comprada na conversa, no mesmo dia, e nunca do modelo. Ela recusa o que passa do saldo.
- A API grava a indicação como oferta da tarefa e devolve o id. **A reserva acontece só no `POST` da pessoa logada**, que manda apenas o id. A API confere dono, horário e saldo, e calcula o total.
- Repetir a reserva da mesma oferta não cobra de novo, e a pessoa não reserva duas vezes o mesmo passeio e horário. Cancelar antes do horário devolve o valor.
- O teto do x402 não muda: continua em USDC, pago pela carteira da demonstração.

## Alternativas consideradas

- **Reserva paga via x402:** mistura o dinheiro do passageiro com o das consultas e exige novo preço, teto, estorno e idempotência de pagamento.
- **O agente reserva sozinho:** um erro do modelo gastaria o saldo sem ninguém conferir.
- **Saldo só no navegador:** seria alterável pela própria pessoa e sumiria ao recarregar.
- **Uma linha por reserva, com transação:** mais itens e mais permissão, sem ganho para até 50 reservas.

## Consequências

- Nenhuma permissão nova na AWS: a API já lê e grava itens nessa tabela.
- Agente e API são publicados juntos: o agente anterior recusa o campo `saldoCentavos`.
- As vagas são as do momento da consulta. A reserva é simulada e não baixa vagas no fornecedor.
- O registro expira 90 dias depois da última mudança, e o saldo volta ao inicial.
- A role do buyer, que escreve na mesma tabela, poderia alterar o saldo fictício se fosse comprometida (mesmo limite do ADR 0012).
