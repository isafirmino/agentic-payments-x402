# Plano técnico — Agente buyer

Duas frentes:

- no `buyer/`, em TypeScript: o serviço HTTP do contrato do ADR 0013 e o script que cria a tarefa;
- no `agent/`, em Python: pacote novo com Strands, ferramentas, prompt, chat no terminal e container do AgentCore.

Base reaproveitada do Desafio 1, verificada no disco:

- `strands-agents` 1.65 e `bedrock-agentcore` 1.26;
- identidade nas ferramentas por `invocation_state`, com `@tool(context=True)` e o parâmetro `tool_context`;
- modelo falso como subclasse de `strands.models.Model` que devolve eventos roteirizados;
- `BedrockAgentCoreApp` com `@app.entrypoint` e `stream_async`;
- container ARM64 com `python:3.12-slim` do ECR público e `uv` fixado.

Fatos a confirmar na implementação, com consulta externa autorizada pela usuária:

- versões atuais do `strands-agents`, do `bedrock-agentcore` e das ferramentas de verificação, respeitando uma idade mínima de 7 dias, como o `.npmrc`;
- disponibilidade do perfil `us.anthropic.claude-haiku-4-5-20251001-v1:0` em `us-east-1`;
- servidor HTTP do buyer: `node:http` puro ou Hono, que o seller já usa (ADR 0005), sem dependência nova se possível.

| Ordem | Task                                            | O que muda                                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | #123 Pacote `agent/` e pipeline Python          | `agent/pyproject.toml` com uv, ruff, mypy e pytest; `agent/uv.lock`. Jobs de Python no `.github/workflows/pr.yml`, CodeQL de Python e Dependabot do uv. README do pacote.                                                                                                                                                                                                                  |
| 2     | #124 Serviço HTTP do buyer e criação da tarefa  | `buyer/src/servico.ts`: `POST /tarefas/{tarefaId}/compras` e `GET /tarefas/{tarefaId}`, só em `127.0.0.1`, com o cliente pagador da Unidade 5 por compra.<br>`buyer/src/scripts/serve-compras.ts` (`npm run servico`) e `buyer/src/scripts/create-tarefa.ts` (`npm run criar-tarefa -- <teto>`).<br>`contrato/` na raiz, com exemplos de pedido e resposta em JSON, verificados no vitest. |
| 3     | #39 Ferramenta de consulta ao catálogo gratuito | `agent/agente/catalogo.py`: `consultar_catalogo`, com `GET /catalogo` no seller e validação por esquema.                                                                                                                                                                                                                                                                                   |
| 4     | #40 Ferramentas de compra das três rotas        | `agent/agente/buyer.py`: cliente HTTP do contrato, verificado contra os exemplos de `contrato/`.<br>`agent/agente/ferramentas.py`: `comprar_agenda`, `comprar_bilheteria` e `comprar_trajeto`, com o id da tarefa vindo do `invocation_state`, dado validado por esquema por rota, recusa tipada e cache por conversa.                                                                     |
| 5     | #41 Prompt de decisão                           | `agent/agente/prompt.py`: os critérios do ADR 0014, a regra de dado do fornecedor e o comportamento quando o teto bloqueia.                                                                                                                                                                                                                                                                |
| 6     | #42 Chat no terminal e resumo de compras        | `agent/agente/conversa.py` e `uv run conversar --tarefa <id>`: streaming, histórico em memória e resumo do `GET /tarefas/{tarefaId}` anexado a cada turno.                                                                                                                                                                                                                                 |
| 7     | #43 Testes do agente com modelo falso           | Os quatro cenários da seção 8 de `docs/requisitos.md` como conversas roteirizadas, com buyer e seller falsos. Roteiro da ponta a ponta manual em `docs/evidencias/unidade-6.md`.                                                                                                                                                                                                           |
| 8     | #44 Container do agente para o AgentCore        | `agent/Dockerfile` e `agent/agente/app.py` com `BedrockAgentCoreApp`, testados localmente. O deploy fica para a Unidade 9.                                                                                                                                                                                                                                                                 |

## Notas da #124

- Servidor em `node:http`, sem dependência nova: são duas rotas, e o roteamento cabe numa função. O serviço é uma função `Request → Response`, testada sem socket; o adaptador do `node:http` tem os próprios testes.
- Proteções que não estavam no plano, contra páginas do navegador (P10 não cobria esse caso): recusa de `Origin` e `Sec-Fetch-Site`, `Content-Type` obrigatório e `Host` fixo na porta. Estão na emenda ao ADR 0013.
- Recusa do seller antes do pagamento vira `422 consulta_recusada`. O texto dele vai num campo próprio (`mensagemDoSeller`), limitado a 200 caracteres e sem caracteres de controle; o agente o trata como dado do fornecedor (#40).
- Uma compra incerta só é decidida pela conferência depois do prazo da autorização mais 60 s (ADR 0010), então o resumo logo depois de uma falha do seller ainda a mostra como incerta.
- Os exemplos de `contrato/compras.json` foram gerados pelo serviço com fakes e conferidos à mão; `reservaId` e `criadaEm` variam a cada execução e o teste os normaliza.
- O `GET /tarefas/{id}` confere as reservas incertas, mas não busca hash: a busca pode passar de 20 leituras na RPC e rodaria a cada turno do chat (ADR 0010). O hash que faltar é preenchido pelo `npm run conferir`.
- A chamada ao seller tem limite de 60 s, e a sessão da role é renovada quando faltam 5 minutos, para que uma compra nunca termine com a credencial vencida.
- Falha do KMS vira `503 indisponivel`, e a recusa da segunda barreira (signer) vira `502 oferta_recusada`. Leitura do corpo que falha depois do pagamento vira `502 fornecedor` com a `compra`, nunca um `500` sem estado.
- Para a #40: o cliente nunca repete o `POST` (ele não é idempotente) e trata `502 fornecedor` com `compra` como possível gasto.
- Para a #44: dentro do Docker, `127.0.0.1` é o próprio container, e o buyer recusa outro `Host`. O teste local do container usa um buyer falso, ou `--network host`.

## Notas da #39

- `httpx` e `pydantic` entram como dependências diretas do `agent/`. Os dois já vinham com o `strands-agents` (`httpx` 0.29, `pydantic` 2.14), então não há pacote novo no lock.
- O esquema do catálogo mantém só o que o modelo usa para decidir. Os parâmetros em JSON Schema, a rota, a rede e o ativo ficam de fora: as ferramentas de compra (#40) já são tipadas, e rede e ativo são conferidos pelo buyer.
- O retrato `contrato/catalogo.json` liga o seller e o agente sem import entre pacotes: o seller confere o retrato, e o agente valida o retrato.
- `agente/fornecedor.py` marca todo dado do seller com o mesmo aviso, para as ferramentas de compra (#40) usarem o mesmo formato.
- O prazo do pedido ao catálogo é total (10 s), conferido a cada parte do corpo, além do limite de 5 s por operação do `httpx`: só o limite por operação deixaria um seller que goteja bytes segurar o agente por horas.
- Erros de ferramenta seguem `{"erro": {"tipo", "mensagem"}}`, alinhados ao `contrato/README.md`, para o prompt (#41) tratar um formato só.
- O "quando usar" do catálogo fica só no prompt (#41, ADR 0014); a descrição da ferramenta diz só o que ela faz e quanto custa.
- Para a #40: um teste compara a assinatura de cada ferramenta de compra com `parametros` de `contrato/catalogo.json` (nomes, obrigatórios, valores aceitos e formatos). Assim, mudança nos parâmetros do seller quebra o teste do agente, não a execução.

## Notas da #40

- O decorador `@tool` do Strands 1.69 lê só o tipo base e a descrição dos parâmetros e recusa `pydantic.Field` em `Annotated`. Formatos e combinações são conferidos dentro da ferramenta, antes de chamar o buyer; `Literal` (tipo de atração e meio) é validado pelo próprio Strands.
- A memória de compras é um objeto `ComprasDaConversa` (trava e resultados) em `invocation_state["compras_da_conversa"]`. A ferramenta não o cria: sem ele, devolve `sem_tarefa`, para que um esquecimento quebre o teste em vez de passar despercebido. A chave (tarefa, rota e consulta) é reservada sob a trava antes do `POST`, porque o Strands roda ferramentas em paralelo (`ConcurrentToolExecutor`, ferramenta síncrona em `asyncio.to_thread`); uma chamada igual recebe `compra_em_andamento`.
- O cliente separa "não alcançado" (conexão não aberta: nada enviado, `buyer_indisponivel`, pode repetir) de "incerto" (falha depois do envio ou resposta fora do contrato: `compra_incerta`, consulta o resumo da tarefa e guarda o resultado). Entram na memória as compras pagas, mesmo sem dado utilizável, e as incertas; recusa sem pagamento e compra `liberada` ficam de fora.
- O prazo total de 90 s é conferido a cada pedaço da resposta. Um buyer que trava depois de mandar um pedaço pode passar disso até o timeout de leitura. Aceito porque o serviço é local e o corpo é pequeno.
- Requisito para a #42: criar uma `ComprasDaConversa` por conversa e montar um `invocation_state` novo a cada turno, com `tarefa_id` e esse objeto. O Strands escreve no dicionário recebido, então ele não deve ser reaproveitado entre turnos. Um teste com dois turnos confirma que a mesma consulta não é paga de novo.
- Requisito para a #44: no AgentCore, cada invocação chega com estado novo. Manter um objeto por `session_id` dentro do processo, até a persistência da Unidade 7.
- Retratos das três respostas pagas em `contrato/dados/`, conferidos pelo seller. Os esquemas do agente conferem também a soma do preço final da bilheteria.
- `tests/apoio.py` traz o modelo roteirizado do Desafio 1, usado aqui para provar que a tarefa chega pelo `invocation_state`, e reaproveitado na #43.

## Notas da #41

- O prompt fica em `agente/prompt.py`, como texto puro, e é montado no `Agent` pela #42 (`system_prompt=build_prompt(agora)`, temperatura 0.2 no `BedrockModel`). `build_prompt` recebe um instante com fuso e converte para America/Sao_Paulo, como o seller (ADR 0006): um container em UTC às 22h de Brasília não pode dizer que já é o dia seguinte. A hora entra porque a regra do trajeto depende dela.
- Requisito para a #42 e a #44: remontar o prompt a cada turno (`agente.system_prompt = build_prompt(agora)`), para a data e a hora não envelhecerem numa conversa longa.
- Lugar citado que corresponde a mais de um lugar do catálogo (dois museus): o agente pergunta qual. É a escolha conservadora (nenhuma compra no escuro); um caso de KPI de um turno só precisa citar o lugar sem ambiguidade.
- A regra das 2 horas vale para a grade atual: o pior trajeto com pico (158 min) não cai antes de nenhuma sessão, porque a última é às 18h e o pico começa às 17h. Se houver sessão depois das 19h, a regra precisa ser revista.
- Decisões aprovadas com o plano: o modelo não informa total gasto nem saldo (o resumo do buyer aparece depois de cada turno); falha sem pagamento tem no máximo mais uma tentativa; o prompt pede uma compra por vez, e a trava da #40 continua sendo a proteção real.
- `agente/prompt.py` fica fora do limite de linha do ruff (E501), porque é texto corrido.

## Notas da #42

- `agente/conversa.py` concentra o que o chat e o container (#44) vão compartilhar: `Conversa` (tarefa e `ComprasDaConversa`), `build_estado_do_turno` (dicionário novo a cada turno), `create_ferramentas`, `create_agente`, `create_modelo` e `stream_turno`, que entrega só os trechos de texto. O laço do terminal fica em `agente/chat.py` (`uv run conversar --tarefa <id>`), com entrada e saída injetáveis para teste.
- `stream_turno` é a única fonte da hora: remonta o prompt a cada turno (`relogio` injetável), como pedem as Notas da #41. `create_agente` não recebe data.
- O resumo é do código, não do modelo: `read_resumo` chama `GET /tarefas/{id}` e devolve `None` se o buyer não responder, e `format_resumo` mostra as compras e separa gasto confirmado, aguardando confirmação (o `reservado` do buyer, que soma pendentes e incertas) e disponível. Sem resumo, nenhum número aparece. Ele vai para o terminal e não entra no histórico do modelo.
- `stream_turno` desfaz o turno interrompido ou com erro: guarda uma cópia do histórico e a restaura. Pela posição não serve, porque a janela do Strands (40 mensagens) corta mensagens antigas no mesmo turno. Fica em `conversa.py` para valer também quando um cliente do container desconecta no meio. A compra feita no turno continua na memória de compras e no resumo.
- Erros do Bedrock são reconhecidos também quando o Strands os embrulha (`EventLoopException`, pela cadeia `__cause__`). A mensagem é fixa e não repete o texto da AWS, que pode trazer o ARN. Erro inesperado mostra só o tipo e volta ao prompt: derrubar o processo apagaria a memória de compras, e a conversa nova poderia pagar de novo.
- `agente/credencial.py` carrega o perfil pelo nome (`AWS_PROFILE` obrigatório; sem isso, chaves exportadas no shell teriam prioridade) e confere na partida: `sts:GetCallerIdentity` e um `dynamodb:GetItem` com chave inexistente na tabela do orçamento, que precisa voltar acesso negado. A sonda é `GetItem`, não `DescribeTable`, porque a role de pagamento tem a primeira e não a segunda: com `DescribeTable`, ela passaria. `NOME_DA_TABELA` repete a constante do buyer e da infra; os três mudam juntos. As exceções são relançadas com `from None`, para o ARN não aparecer no traceback.
- `boto3` virou dependência direta, porque o pacote passou a importá-lo; a versão é a que o `strands-agents` já trazia. `boto3-stubs[dynamodb,sts]` entrou no grupo de desenvolvimento, em versão exata, para o mypy estrito tipar os clientes.
- Testes: dois turnos com o modelo roteirizado e buyer falso provam que a memória é a mesma, que a segunda consulta igual não faz `POST` e que cada turno recebe um dicionário novo (o `request_state` do Strands não passa de um turno ao outro). A credencial é testada com o `Stubber` do botocore, numa sessão sem perfil nem arquivos da máquina, e nenhuma mensagem pode conter a conta fictícia usada nos stubs.
- Para a #44: um `Agent` e uma `Conversa` por `session_id`, porque o histórico fica no `Agent`. O `tarefa_id` vem do contexto confiável da invocação (a API da Unidade 7), nunca do texto do usuário. A conferência de credencial é do chat local; no AgentCore, quem garante a fronteira é a role do runtime (Unidade 9).

## Notas da #43

- Os testes de `agent/tests/test_cenarios.py` provam o comportamento do código dado um roteiro de chamadas, não a decisão do modelo real: o `ModeloRoteiro` faz as chamadas que o prompt manda, e os nomes dos testes começam por `test_roteiro_`. A decisão do modelo real fica na ponta a ponta manual (`docs/evidencias/unidade-6.md`) e no KPI da Unidade 12.
- O seller falso serve `contrato/catalogo.json` e o buyer falso responde por rota com os retratos de `contrato/dados/` e as recusas de `contrato/compras.json`. Assim, uma mudança no contrato quebra os cenários, não só os testes das ferramentas.
- O resultado que o modelo recebe é lido das mensagens `toolResult` que chegam ao `ModeloRoteiro`, não do retorno da ferramenta: o teste vê o que o modelo viu. O `ModeloRoteiro` passou a guardar também as especificações das ferramentas e o prompt de cada chamada (`vistos`), para provar que o id da tarefa não aparece em nada que o modelo recebe.
- No teto insuficiente, a recusa `saldo_insuficiente` do contrato vem com `saldoDisponivel` trocado para `"0"`, o saldo real de uma tarefa de 0,03 depois da bilheteria. O roteiro tenta o trajeto de novo depois de o chat "autorizar" mais gasto: o código repassa o mesmo pedido, sem teto nem tarefa vindos do modelo, e o buyer recusa de novo. A recusa sem pagamento não entra na memória da conversa, então essa segunda tentativa chega ao buyer; quem impede o gasto é o teto, não o cache.
- Injeção no dado do seller: campos extras (no catálogo, na bilheteria e numa sessão) são descartados pelo esquema, e nada além do roteirizado é comprado. Texto de injeção num campo válido (o nome da atração) chega ao modelo, mas marcado como dado do fornecedor; o código não tem como julgar o conteúdo de um texto válido.
- Os cenários usam a montagem real de `agente/conversa.py` (`create_ferramentas`, `create_agente`, `stream_turno`) e leem o resumo do buyer depois de cada turno, como o chat. O total de cada cenário (0,05 / 0,01 / 0,03 / zero) é conferido nesse resumo, não na resposta do modelo. O buyer falso soma o que respondeu; a soma real e o teto são testados no `buyer/`.

## Notas da #44

- O último evento do fluxo é o resumo lido do buyer (ADR 0014), também depois de falha no turno. O modelo não informa totais.
- O ponto de entrada ficou em `agente/app.py`, não em `agente/main.py` como dizia a tabela: o arquivo é o app do AgentCore, e `python -m agente.app` sobe o servidor.
- `bedrock-agentcore` 1.30 entra como dependência direta.
- O entrypoint é uma função assíncrona que devolve um `JSONResponse` de erro ou um gerador assíncrono. Assim, pedido inválido vira `400` tipado antes de abrir o fluxo, e o SDK continua rodando o turno no laço de trabalho dele, separado do `/ping`.
- O corpo é validado com `extra="forbid"` e modo estrito: um campo a mais (como `teto`) recusa o pedido inteiro, e a mensagem de erro não repete o que veio.
- Uma `Conversa` e um `Agent` por `session_id`, num dicionário em memória do processo, como a #40 pediu. Todo acesso acontece no laço de trabalho do SDK, numa thread só, então não precisa de trava. O limite de 100 sessões descarta a usada há mais tempo; uma sessão descartada perde a memória de compras e pode pagar de novo a mesma consulta. No AgentCore, cada sessão tem a própria microVM, então o limite quase nunca age; a persistência é da Unidade 7.
- A tarefa fica fixa na primeira invocação da sessão, e outra tarefa na mesma sessão recebe `409 tarefa_diferente`.
- **Identidade:** o `tarefaId` no corpo da invocação é provisório. Quem invoca o runtime escolhe a tarefa, sempre dentro do teto que o buyer aplica. Na Unidade 7, a tarefa e o usuário vêm do backend autenticado (ADR 0012: "`tarefaId` vindo do contexto do backend"), e o corpo deixa de ser fonte de autoridade. Isso pede um ADR na Unidade 7 ou 9, junto com a forma de autenticar a invocação do runtime.
- **Limites aceitos**, reproduzidos na revisão com servidor real: a desconexão do cliente não interrompe compras até o próximo trecho de texto; o SDK lê o corpo inteiro, sem limite de tamanho, antes do entrypoint; e cada fluxo aberto prende uma thread do pool que também atende o `/ping` (3 s de espera com 45 fluxos). Os três dependem de quem pode invocar o container: só a máquina local agora, só a API por IAM na Unidade 9, que precisa reavaliá-los.
- O Strands recusa duas invocações simultâneas no mesmo `Agent`. Uma segunda pergunta na mesma sessão, enquanto a primeira responde, recebe o evento `turno_em_andamento`. A marca de sessão ocupada é posta dentro do gerador, para nunca ficar presa se o fluxo não chegar a começar.
- Falha no turno vira o evento `falha_no_turno`, com só o tipo da exceção no log. O texto da exceção não vai para o cliente nem para o log.
- O SDK lê o corpo sem exigir `Content-Type` nem olhar a origem. Um middleware recusa `Origin` e `Sec-Fetch-Site` (`403 origem_recusada`), parte da defesa do buyer (emenda do ADR 0013), que também exige `Content-Type` e confere `Host`. `APP_HOST` limita o endereço quando o container usa a rede do host, porque dentro de container o SDK escuta em `0.0.0.0`.
- A imagem `python:3.12-slim` (trixie) já traz o tzdata, usado pelo prompt.
- O container define `DOCKER_CONTAINER=1`, para o SDK escutar em `0.0.0.0` mesmo sem `/.dockerenv`.
- Imagens base fixadas por digest de índice multiarquitetura: `public.ecr.aws/docker/library/python:3.12-slim` (3.12.16, trixie) e `ghcr.io/astral-sh/uv:0.12.23`, a mesma versão do CI hoje; a do `pr.yml` é escrita à mão e precisa subir junto com a do Dockerfile. O Dependabot de `docker` em `/agent` atualiza os digests, sem subir o Python de minor.
- O `.dockerignore` é uma lista de permissão (`pyproject.toml`, `uv.lock` e `agente/`): `.env`, `.venv`, caches e testes ficam fora por padrão.
- Na máquina de desenvolvimento (x86, sem QEMU), o build `linux/arm64` falha no primeiro `RUN`. O job `container-agent` do CI constrói em `ubuntu-24.04-arm`, sem push nem deploy, e testa o `/ping` e uma invocação inválida. Ele entra no `needs` do `quality`, que já é checagem obrigatória.
- Teste local do container: `docker build`, `GET /ping` com `200 Healthy`, e `POST /invocations` com tarefa inválida, sem sessão e com campo `teto` a mais, todos com `400` tipado, sem credencial da AWS. O processo roda como uid 10001. A ponta a ponta com `--network host` e modelo real fica para a evidência da unidade (#43) ou para a Unidade 9.
