# 08 — Frontend

Issue: #50

## Problema

Até aqui, um convidado consegue usar o agente só pela CLI. Na vida real, quem viaja espera usar um portal web autenticado — como a área "Minhas Viagens" de uma companhia aérea — para acompanhar sua viagem, pedir um roteiro no destino em linguagem natural, ajustar o orçamento da conversa fora do chat quando quiser e enxergar com transparência o que o assistente comprou em seu nome.

## Solução

Uma interface web em **Astra Companhia Aérea** (_"Da chegada ao último passeio."_), simulando a área **Minhas Viagens** de um passageiro em estadia em Florianópolis (`GRU → FLN`).

- Antes do login, a tela apresenta a identidade da Astra e exige autenticação com conta convidada no Amazon Cognito (senha + MFA), sem fazer nenhuma chamada à API.
- Depois do login, o passageiro vê o cartão ilustrativo da sua viagem em andamento em Florianópolis (chegada hoje, volta em 10 dias, reserva fictícia `FLN402`, com aviso de dados fictícios e USDC de teste na Base Sepolia) e, abaixo dele, o **Assistente de Passeios** ao lado do painel **Orçamento e consultas x402**.
- Antes da primeira mensagem, a seção recolhida **Opções avançadas** permite escolher o teto da tarefa (padrão `0,05` USDC; `0` desativa compras; máximo `1,00` USDC). No primeiro envio, o frontend cria a tarefa na API, trava o teto na tela e conduz a conversa; um botão **Nova conversa** permite iniciar outra tarefa com novo teto.
- A cada resposta, o painel lateral exibe o saldo oficial vindo do backend (`teto`, `gasto confirmado`, `reservado`, `disponível`), a lista de compras registradas (rota, preço em USDC, estado e link para a transação na Base Sepolia quando houver hash válido) e eventuais avisos da API.

## Histórias

1. Como convidado, eu quero entrar pela tela do Cognito com PKCE a partir da página da Astra, para acessar o assistente sem que minha senha passe pelo frontend.
2. Como pessoa não autenticada, eu não consigo acessar o chat nem disparar chamadas à API antes de concluir o login.
3. Como convidado, eu quero ver o contexto da minha viagem a Florianópolis e sugestões clicáveis de pedidos que preencham o campo sem enviar sozinhas, para entender rapidamente como usar o assistente.
4. Como convidado, eu quero perguntar diretamente no chat usando o teto padrão de `0,05` USDC sem precisar abrir configurações.
5. Como convidado, eu quero abrir **Opções avançadas** antes da primeira mensagem e definir outro teto (como `0,03` ou `0,00` USDC), para limitar ou desativar compras naquela tarefa.
6. Como convidado, eu quero ver erro claro em português se digitar um teto inválido (negativo, acima de `1,00`, mais de 6 casas ou texto inválido), antes mesmo de iniciar a tarefa, sabendo que o backend continua sendo a autoridade final.
7. Como convidado, depois que a tarefa começa, eu quero ver o teto travado fora do chat e poder clicar em **Nova conversa** para abrir uma nova tarefa com outro teto.
8. Como convidado, eu quero ver a resposta do assistente formatada com negrito e listas de forma segura (sem interpretar HTML nem gerar links clicáveis a partir do texto do agente), para ler o roteiro com clareza mesmo com conteúdo vindo de fornecedores externos.
9. Como convidado, eu quero ver no painel lateral cada compra realizada (rota, valor, estado e link para a Base Sepolia), o total gasto e o saldo disponível vindos do backend, ou a indicação explícita de que nenhuma compra foi feita.
10. Como convidado, quando a sessão expirar (`401`), eu quero manter visível o que já estava na tela e receber um aviso claro com botão para entrar novamente.
11. Como convidado, quando a API falhar de forma incerta (`502`, queda de rede ou prazo excedido), eu quero que o frontend nunca reenvie o `POST` automaticamente e atualize (ou me deixe atualizar) o resumo via `GET /tarefas/{id}`, para saber se houve compra.
12. Como convidado, eu quero clicar em **Sair** para encerrar minha sessão no navegador e no Cognito.

## Critérios de aceite

- [ ] O pacote `frontend/` roda em TypeScript com React e Vite, em porta fixa `http://localhost:5173` (`strictPort: true`), e gera build estático (`npm run build`).
- [ ] Sem login, a interface exibe apenas a tela de entrada da Astra e não chama nenhuma rota da API.
- [ ] O login usa o fluxo de código de autorização do Cognito com PKCE (`S256`) e `state`, troca o código em `/entrar`, mantém o `access_token` apenas em memória e descarta o `refresh_token`.
- [ ] O botão **Sair** limpa o estado em memória e redireciona para o `/logout` do Cognito (`logout_uri`).
- [ ] A tela autenticada exibe a área **Minhas Viagens** da Astra (cartão ilustrativo de viagem a Florianópolis com aviso de dados fictícios e Base Sepolia), o chat com 3 sugestões clicáveis (que apenas preenchem o campo) e o botão **Nova conversa**.
- [ ] **Opções avançadas** fica recolhida por padrão antes da primeira mensagem, permite definir o teto (`0` a `1,00` USDC, padrão `0,05`, vírgula ou ponto, até 6 casas), trava o teto assim que a tarefa é criada e nunca envia teto em `POST /tarefas/{id}/mensagens`.
- [ ] O painel de compras e orçamento mostra teto, gasto confirmado, reservado, disponível, avisos da API, botão **Atualizar resumo** e cada compra com rota, preço formatado em USDC, estado e link validado para `https://sepolia.basescan.org/tx/<hash>`.
- [ ] A resposta do agente é renderizada com formatação segura (parágrafos, listas e `**negrito**`), sem `dangerouslySetInnerHTML`, sem interpretar tags HTML e sem links clicáveis oriundos do texto do agente.
- [ ] Em `401`, o token é limpo, o histórico/resumo permanecem visíveis e aparece aviso com ação de novo login. Em erro incerto (`502`, rede, prazo), nenhum `POST` é reenviado e o resumo é atualizado via resposta ou `GET /tarefas/{id}`.
- [ ] Os testes cobrem componentes, formatador seguro, validação de teto, PKCE/login e fluxo completo contra todos os exemplos de `contrato/api.json`, com cobertura ≥ 80%.
- [ ] O pacote `frontend/` está integrado ao CI (`quality-node` + build), ao Dependabot e ao `.pre-commit-config.yaml`, com `frontend/.env.example` contendo só valores fictícios e roteiro de verificação manual em `docs/evidencias/unidade-8.md`.

## Decisões de implementação

- **Stack e pacote:** `frontend/` em TypeScript com React, Vite e CSS próprio, sem dependência de outros pacotes locais e sem biblioteca externa de Markdown ou CSS ([ADR 0018](../../docs/adr/0018-construir-o-frontend-com-react-vite-e-token-em-memoria.md)).
- **Identidade e contexto simulado:** marca fictícia **Astra Companhia Aérea** (_"Da chegada ao último passeio."_), área **Minhas Viagens** com viagem ilustrativa `São Paulo (GRU) → Florianópolis (FLN)`, chegada hoje, volta em 10 dias e reserva `FLN402`. Os dados do cartão são puramente visuais e nunca são injetados no texto enviado ao agente.
- **Autenticação e sessão:** redirecionamento ao Cognito Hosted UI com `response_type=code`, `scope=openid`, `state` e `code_challenge` (`S256`). `state` e `code_verifier` ficam em `sessionStorage` só durante o ida-e-volta e são apagados imediatamente em `/entrar`. `access_token` fica apenas em memória; `refresh_token` é descartado. Logout redireciona ao `/logout` do Cognito.
- **Contrato com a API:** consome exatamente o contrato da Unidade 7 (`POST /tarefas`, `GET /tarefas/{id}`, `POST /tarefas/{id}/mensagens` em `contrato/api.json`), sem alterar `api/` nem `buyer/`. Valores monetários são tratados em unidades inteiras (`bigint`, 6 casas decimais), nunca em ponto flutuante. Prazo de mensagem de 6 minutos (maior que os 290 s da API).
- **Criação da tarefa:** a tarefa é criada automaticamente no envio da primeira mensagem, com o teto configurado em **Opções avançadas** (ou padrão `0,05` se não alterado). Se `POST /tarefas` falhar, a mensagem não é enviada; se `POST /tarefas` tiver sucesso e `POST /mensagens` falhar, a conversa permanece na mesma tarefa sem criar duplicata.
- **Segurança de renderização:** formatador próprio converte apenas parágrafos, listas (`-` / `*`) e `**negrito**` em elementos React puros. Qualquer tag HTML aparece como texto literal e nenhum link é criado a partir do texto do agente. Links do Basescan são montados só quando o `hash` da compra casa exatamente com `^0x[0-9a-f]{64}$` (case-insensitive) e usam `rel="noopener noreferrer"`.
- **Configuração:** variáveis `VITE_API_URL`, `VITE_COGNITO_URL_DE_LOGIN` e `VITE_COGNITO_CLIENT_ID`, validadas na inicialização. Sem valores reais no Git; `frontend/.env.example` traz apenas exemplos fictícios.
- **Onde roda nesta unidade:** localmente em `http://localhost:5173`, falando com a API local (`ORIGEM_DO_FRONTEND=http://localhost:5173`) e com o Cognito real. Publicação na AWS fica na Unidade 9.

## Decisões de teste

- **Unitários:** PKCE (`S256` e `state`), troca de código e logout, validação e formatação de teto em `bigint` (sem float), cliente HTTP da API (incluindo todos os exemplos de `contrato/api.json`), e formatador seguro (negrito, listas, neutralização de HTML/scripts e ausência de links).
- **Componentes e fluxo (Vitest + Testing Library + jsdom):** tela de entrada bloqueando chamadas sem login, callback `/entrar` com erro ou sucesso, fluxo completo de conversa com criação automática da tarefa, Opções avançadas travando o teto, painel de compras com link validado do Basescan e estado vazio, expiração `401` preservando a tela, erro `502`/rede sem reenvio de `POST` e botão **Atualizar resumo**.
- **Manual:** login real com Cognito + MFA no navegador e execução dos cenários na tela, documentados em `docs/evidencias/unidade-8.md`.

## Fora de escopo

- Publicação do frontend na AWS (Unidade 9, `#56`), incluindo avaliação do serviço de hospedagem disponível na conta.
- Alterações em `buyer/`, `api/` ou `infra/`.
- Exposição estruturada de tentativas de compra recusadas no resumo da API.
- Histórico persistido entre recarregamentos de página ou lista de tarefas anteriores.
- Pagamento humano via MetaMask.

## Emenda — 2026-12-15

Depois de usar a tela publicada, a usuária pediu um visual de companhia aérea e mais clareza sobre o que o agente compra:

- A viagem vira um **bilhete** (cartão de embarque fictício), e a página ganha capa ilustrada.
- O chat abre pelo botão **"Procurando algo para agora ou quer ajuda para se programar? Fale com nosso agente!"** ou por uma das três ideias, que só preenchem o campo.
- A resposta aparece conforme é escrita, com o quadro **O que o agente fez** ([ADR 0021](../../docs/adr/0021-transmitir-a-resposta-e-as-etapas-do-agente.md)): o que foi comprado, de quem, para quê, o preço e o link do pagamento, ou o bloqueio pelo teto.
- O texto diz que o agente compra **informação**; nenhum ingresso ou lugar é reservado.
- Etapa sem desfecho aparece como pagamento ainda sem confirmação, e fluxo cortado segue a regra de erro incerto: nada é reenviado.

## Emenda — 2026-12-15 (conversa do passageiro)

Na tela publicada, a resposta ficou confusa: contava tentativas de compra, listava uma sessão que já tinha passado e repetia gastos. A usuária decidiu que o passageiro só quer saber do passeio. Esta emenda muda a anterior e o painel sempre visível:

- A conversa não mostra compras, preços de consulta, teto nem total gasto. Ela traz a recomendação, a chegada, as vagas e o preço do passeio, e avisa que nenhum lugar foi reservado.
- Teto, total gasto, compras e o quadro **O que o agente fez** ficam em **Opções avançadas**, fechada por padrão, para quem acompanha a demonstração. O total gasto continua disponível, como o enunciado pede.
- O que o modelo escreve antes de uma consulta não fica na tela; no lugar, aparece o andamento em linguagem simples.

## Emenda — 2026-12-15 (página inicial, login no cartão e saldo)

A usuária pediu uma página inicial de companhia aérea, login sem a tela da AWS e saldo para os passeios. Esta emenda reverte o login pela tela do Cognito e o "nenhum lugar é reservado":

- **Página pública:** busca de voos (origem, destino, ida e volta), vitrine de passeios, hotéis e carros. Voos, hotéis e carros são simulados e não se reservam. Nada chama a API antes do login.
- **Login:** o botão do cartão de explicação o vira e mostra e-mail e senha. A página fala direto com o Cognito, troca a senha provisória e aceita o código do autenticador. **Sair** limpa o que está em memória, sem passar pelo `/logout` do Cognito ([ADR 0023](../../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md)).
- **Chat flutuante:** fica no canto da página. Sem login, convida a entrar e guarda o pedido escolhido na vitrine.
- **Saldo e reserva:** depois do login, aparecem o saldo fictício e **Meus passeios**. O cartão indicado pelo agente mostra o total e o botão **Reservar**; o saldo só muda com o toque da pessoa, e cancelar devolve o valor ([ADR 0022](../../docs/adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)).
