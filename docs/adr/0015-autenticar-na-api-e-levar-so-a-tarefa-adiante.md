# 0015 — Autenticar na API e levar só a tarefa adiante

Status: aceita

Data: 2026-12-15

## Contexto

A Unidade 7 abre o agente a convidados. O ADR 0012 pede que o `tarefaId` venha do contexto do backend, e o ADR 0013 previa um token no serviço do buyer nesta unidade. Falta decidir onde o token é conferido, quem define o teto e o que o agente e o buyer sabem do usuário.

## Decisão

- Uma API nova é a única entrada de usuários: tela ou CLI → API → agente → buyer. Ela valida o access token e confere de quem é a tarefa em todas as rotas.
- O token para na API. O agente e o buyer recebem só o id da tarefa e são protegidos por quem pode chamá-los: `127.0.0.1` agora, IAM na Unidade 9.
- O convidado define o teto ao criar a tarefa, até o limite do ADR 0001. O teto não muda depois.
- Uma tarefa é uma conversa: o id da tarefa é o id da sessão do agente. O histórico fica em memória.
- A API não tem acesso ao KMS nem assume a role de pagamento.

## Alternativas consideradas

- **Repassar o token até o agente e o buyer:** o token chegaria perto do modelo e dos dados do seller, e três serviços teriam de validá-lo. O buyer não ganha proteção: o teto vale do mesmo jeito.
- **Autorizador do API Gateway no lugar da validação na API:** não funciona localmente e não confere de quem é a tarefa. Pode ser somado na Unidade 9.
- **Teto definido só pela operadora:** impede o convidado de configurar a tarefa, que é requisito do desafio.
- **Persistir o histórico da conversa:** guarda o que as pessoas escrevem e acrescenta um armazenamento, sem mudar a decisão de compra nem a prestação de contas, que já está na tabela.

## Consequências

- Emenda o ADR 0013: o serviço do buyer não recebe token na Unidade 7.
- Emenda a spec 06, que previa persistir o histórico nesta unidade.
- Se o agente reiniciar, a conversa recomeça sem histórico nem memória de compras, e a mesma consulta pode ser paga de novo, dentro do teto.
- Um convidado pode criar várias tarefas e gastar o saldo da carteira de teste. Com dinheiro real, seria preciso um limite por pessoa.
- Até a Unidade 9, um processo da máquina da operadora pode chamar o agente ou o buyer sem passar pela API, sempre dentro do teto de uma tarefa existente.
