# 07 — API do buyer e acesso

Issue: #45

## Problema

Até aqui, quem cria a tarefa e define o teto é a operadora, com a credencial da AWS dela, e o chat roda na máquina dela. Um convidado não tem como usar o agente, e nada diz de quem é cada tarefa. Expor o agente ou o buyer direto deixaria qualquer pessoa gastar o USDC da carteira.

## Solução

Uma API autenticada fica na frente do agente. O convidado entra com o Cognito, cria uma tarefa com o teto que escolher e conversa com o agente dentro dela. A API confere o token e a dona ou o dono da tarefa antes de qualquer trabalho. O agente e o buyer continuam sem saber quem é o usuário: recebem só a tarefa.

Uma CLI usa a mesma API, com o mesmo login, para quem prefere configurar o teto pelo terminal. Nesta unidade só o Cognito vai para a AWS; a API roda localmente, pronta para virar Lambda na Unidade 9.

## Histórias

1. Como operadora, eu quero convidar cada pessoa, sem cadastro aberto, para saber quem pode gastar da carteira.
2. Como convidado, eu quero entrar com senha e aplicativo autenticador, para que uma senha vazada não baste para usar a minha conta.
3. Como convidado, eu quero definir o teto ao criar a tarefa, para decidir o quanto a conversa pode gastar.
4. Como convidado, eu quero usar o teto padrão de 0,05 USDC sem configurar nada.
5. Como convidado, eu quero conversar com o agente dentro da minha tarefa e ver as compras e o total em cada resposta.
6. Como convidado, eu quero configurar o teto e conversar pela CLI, sem usar a tela.
7. Como pessoa sem token, com token vencido ou de outro aplicativo, eu recebo `401`, e nenhuma tarefa é criada nem compra iniciada.
8. Como convidado, eu não consigo ver nem usar a tarefa de outra pessoa, nem descobrir se ela existe.
9. Como convidado, quando o agente falha no meio da resposta, eu quero saber se houve compra.
10. Como cliente x402 qualquer, eu continuo consultando o catálogo e pagando o seller sem login.

## Critérios de aceite

- [ ] O user pool não aceita cadastro público: só a operadora cria usuários. MFA por aplicativo autenticador é obrigatória.
- [ ] `POST /tarefas`, `POST /tarefas/{id}/mensagens` e `GET /tarefas/{id}` validam o access token do Cognito: assinatura, emissor, validade, uso `access` e id do nosso aplicativo.
- [ ] Sem token válido: `401`, sem gravar tarefa, sem chamar o agente e sem iniciar compra. Os testes provam os três.
- [ ] Tarefa de outra pessoa e tarefa inexistente respondem o mesmo `404`.
- [ ] O teto só é definido na criação da tarefa, de 0 a 1,00 USDC, com padrão de 0,05. Nenhuma rota o altera, e um campo de teto na mensagem recusa o pedido.
- [ ] O token não passa da API: não aparece no pedido ao agente, no log nem em resposta de erro.
- [ ] A resposta de cada mensagem traz o texto do agente e o resumo lido do buyer, também quando o turno falha.
- [ ] A CLI cria tarefa com teto, conversa e mostra o resumo, pela API, com login por navegador. A senha nunca passa pelo nosso código.
- [ ] As rotas do seller continuam sem login.
- [ ] O contrato da API e o da invocação do agente têm exemplos verificados nos pacotes que os usam.
- [ ] O pacote `api/` passa por formatação, lint, tipos e testes no CI, com Dependabot.

## Decisões de implementação

- **Caminho:** tela ou CLI → API → agente → buyer ([ADR 0015](../../docs/adr/0015-autenticar-na-api-e-levar-so-a-tarefa-adiante.md)). Só a API confere o token e de quem é a tarefa.
- **Onde roda:** localmente, em `127.0.0.1`, com o mesmo aplicativo exposto por um handler de Lambda testado. O deploy da API, do agente e do buyer é da Unidade 9.
- **Pacote:** `api/`, em TypeScript com Hono, como o seller. Reusa do `buyer/` a tarefa, o teto e a leitura das reservas, sem importar nada que toque no KMS.
- **Rotas:**
  - `POST /tarefas`, com `{teto?}` em texto decimal (`"0,05"`). Responde `201` com a tarefa.
  - `POST /tarefas/{id}/mensagens`, com `{pergunta}` de 1 a 2000 caracteres. Responde com `{resposta, resumo}`, de uma vez, sem streaming. Se o turno falhar, o erro vem tipado e com o resumo.
  - `GET /tarefas/{id}`: teto, saldos e compras gravadas. Não confere a blockchain; isso acontece no buyer.
- **Token:** só no cabeçalho `Authorization: Bearer`, nunca em cookie. O `sub` do token identifica o usuário e é gravado na tarefa.
- **CORS:** só a origem do frontend, por configuração. Sem configuração, nenhuma origem é aceita.
- **Conversa:** uma tarefa é uma conversa. O id da tarefa é o id da sessão do agente. O histórico fica na memória do agente e se perde se ele reiniciar; tarefa, reservas e compras continuam gravadas.
- **Teto:** o convidado escolhe na criação. Não há limite de tarefas por pessoa: quem é convidado pode, criando tarefas, gastar o saldo de teste da carteira. É um risco aceito, limitado pelo convite e pelo saldo.
- **Identidade:** Cognito só por convite, MFA TOTP obrigatória, tela de login pronta e código de autorização com PKCE, sem segredo de cliente ([ADR 0016](../../docs/adr/0016-entrar-com-cognito-por-convite-e-mfa.md)). O user pool entra na stack existente e é implantado pela operadora.
- **CLI:** cliente da API, com login por navegador e retorno em `127.0.0.1`. O token fica só na memória do processo. O `criar-tarefa` do buyer continua como ferramenta de desenvolvimento.
- **Credencial da API:** localmente, o perfil da operadora. Na Unidade 9, role própria que só cria e lê itens da tabela e invoca o agente, sem KMS.
- **Agente local:** invocado em `127.0.0.1:8080`. O `tarefaId` do corpo passa a ser confiável porque só a API invoca o agente: por convenção local agora, por IAM na Unidade 9.

## Decisões de teste

- **Token:** JWT assinado no teste com chave própria e JWKS em memória. Casos: ausente, malformado, vencido, assinatura errada, outro emissor, outro aplicativo e id token.
- **Acesso:** para cada caso recusado, a tabela e o agente falsos não recebem nenhum pedido.
- **Rotas:** caminho feliz, teto inválido, campo a mais, tarefa de outra pessoa, agente fora do ar e falha no meio do turno.
- **Infra:** testes de template para cadastro fechado, MFA, cliente sem segredo e só com código de autorização.
- **Manual:** convite, login com MFA e uma conversa pela CLI, feitos pela usuária e registrados em `docs/evidencias/unidade-7.md`.

## Fora de escopo

- Deploy da API, do agente e do buyer, e limite de tempo da resposta na AWS (Unidade 9).
- Tela (Unidade 8).
- Histórico de conversa persistido, lista de tarefas e limite de gasto por pessoa.
- Alterar o teto de uma tarefa existente.

## Emenda — 2026-12-15

A MFA do user pool do Cognito passou de obrigatória (`Mfa.REQUIRED`) para opcional (`Mfa.OPTIONAL`, apenas TOTP, sem SMS), conforme o [ADR 0019](../../docs/adr/0019-tornar-mfa-opcional-no-cognito.md). O cadastro fechado só por convite, a política de senha forte (12+ caracteres), o fluxo Authorization Code com PKCE e a validação do access token na API permanecem inalterados.

## Emenda — 2026-12-15

A resposta da mensagem passa a ser transmitida, com as etapas do agente, a quem pede `Accept: text/event-stream` ([ADR 0021](../../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)). Reverte "de uma vez, sem streaming" para a tela; sem o cabeçalho, inclusive na CLI, a resposta continua única.

## Emenda — 2026-12-15 (saldo e reserva simulada)

A API passa a guardar o saldo fictício do passageiro e as reservas de passeio ([ADR 0022](../../docs/adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)): `GET /passageiro`, `POST /tarefas/{id}/reservas` e `POST /passageiro/reservas/{id}/cancelamento`. A resposta da mensagem pode trazer `oferta`. O saldo em reais não se mistura com o teto em USDC. A CLI ignora a oferta.
