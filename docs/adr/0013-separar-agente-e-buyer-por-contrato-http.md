# 0013 — Separar agente e buyer por um contrato HTTP

Status: aceita

Data: 2026-12-14

## Contexto

O ADR 0012 pôs a fronteira de confiança entre o agente, guiado pelo modelo, e o buyer, que aplica o teto, valida a oferta e assina. Ele exige que, a partir da Unidade 6, o agente rode sem credencial que assuma a role de pagamento ou acesse a tabela do orçamento. O agente é Python (Strands) e o buyer é TypeScript (ADR 0003), então eles precisam de um contrato entre processos.

A #38 pedia o agente rodando no Bedrock AgentCore já na Unidade 6. No AgentCore, porém, o agente não alcança um buyer nem um seller rodando na máquina da operadora, e os dois só vão para a AWS na Unidade 9 (ADR 0005 e premissa do ADR 0012).

## Decisão

- O buyer expõe um serviço HTTP com `POST /tarefas/{tarefaId}/compras` (`{rota, consulta}`) e `GET /tarefas/{tarefaId}`. O contrato é o mesmo que a Lambda do buyer vai receber na Unidade 9.
- O serviço não cria tarefa nem altera o teto. A tarefa é criada pela operadora, com a credencial dela; na Unidade 7, pela API autenticada.
- Nesta unidade, o agente e o buyer rodam localmente. O serviço escuta só em `127.0.0.1`, sem token. O agente recebe o id da tarefa na inicialização e o passa às ferramentas pelo estado da invocação, nunca por argumento do modelo.
- O deploy do agente no AgentCore vai para a Unidade 9, junto com o buyer e o seller na AWS. A Unidade 6 entrega o container testado localmente.

## Alternativas consideradas

- **Buyer em Lambda, seller na AWS e agente no AgentCore já na Unidade 6:** traz boa parte da Unidade 9, incluindo a troca da trust policy prevista no ADR 0008, para uma unidade que é sobre a decisão do agente.
- **Agente chamando o buyer como subprocesso:** o subprocesso herda a credencial do agente, o que desfaz a fronteira do ADR 0012.
- **Uma rota por fornecedor no buyer:** três contratos para manter no lugar de um. A rota já é validada contra a tabela de preços do buyer.
- **Segredo compartilhado entre agente e buyer local:** não protege o teto, que o buyer aplica de qualquer forma, e acrescenta um segredo a gerenciar.

## Consequências

- O contrato tem exemplos de pedido e resposta verificados nos dois pacotes, como o ADR 0003 pede.
- Enquanto for local, qualquer processo da máquina pode pedir compra ao buyer, sempre dentro do teto de uma tarefa existente. Esse limite fica no README até a Unidade 7 (token) e a Unidade 9 (IAM).
- O critério "Roda no Bedrock AgentCore" sai da Unidade 6 e entra na Unidade 9.
- Se o buyer mudar de transporte na Unidade 9 (invocação de Lambda em vez de HTTP), o corpo do contrato continua o mesmo; muda só o cliente nas ferramentas do agente.

## Emenda — 2026-12-14 (#124)

O serviço local tem um atacante que o contexto original não considerava: uma página aberta no navegador da operadora pode mandar pedidos para `127.0.0.1`. Por isso, o serviço:

- recusa pedidos com `Origin` ou `Sec-Fetch-Site`, que todo navegador atual manda e o cliente do agente não manda;
- exige `Content-Type: application/json` no `POST`, o que obriga o navegador a um preflight, que o serviço não responde;
- só aceita `Host` igual a `127.0.0.1:<porta>` ou `localhost:<porta>`, contra DNS rebinding.

Fica um risco residual: um navegador antigo, sem `Sec-Fetch-Site`, pode disparar um `GET /tarefas/{id}` sem ler a resposta. Esse pedido só roda a conferência, que é segura, e exige conhecer o UUID da tarefa.

O `POST` não é idempotente: cada pedido pode assinar e pagar. O cliente nunca o repete sozinho e, depois de uma falha, consulta o `GET`. Uma chave de idempotência mudaria o contrato e fica para quando houver necessidade.

O formato exato das respostas fica em `contrato/README.md`.

Na Unidade 9, o transporte muda para invocação de Lambda, e a defesa contra o navegador passa a ser a permissão do IAM.

## Emenda — 2026-12-15 (#45)

O serviço do buyer não recebe token na Unidade 7, como este ADR previa. O token do usuário para na API, que confere de quem é a tarefa e só então chama o agente ([ADR 0015](0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md)). O buyer continua protegido por `127.0.0.1` até a Unidade 9, quando passa a depender do IAM.
