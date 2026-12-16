# agent

Agente buyer da Unidade 6 ([`specs/06-agente/spec.md`](../specs/06-agente/spec.md)): conversa com o viajante, consulta o catálogo gratuito do seller e decide quando vale comprar informação paga. As compras passam sempre pelo buyer, num processo separado, que aplica o teto, valida a oferta e assina ([ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)). O pacote não tem código para assinar nem para mexer no orçamento, e precisa rodar com uma credencial da AWS separada da do buyer, que só invoca o modelo no Bedrock e não assume a role de pagamento nem acessa a tabela ([ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). O perfil dedicado e a verificação dessa credencial estão em [Perfil da AWS do agente](#perfil-da-aws-do-agente).

Python 3.12 com [Strands Agents](https://strandsagents.com), gerenciado pelo [uv](https://docs.astral.sh/uv/) ([ADR 0003](../docs/adr/0003-usar-typescript-e-python-por-pacote.md)).

| Comando                        | O que faz                          |
| ------------------------------ | ---------------------------------- |
| `uv sync --locked`             | Instala exatamente o `uv.lock`     |
| `uv run ruff format --check .` | Confere a formatação               |
| `uv run ruff check .`          | Lint                               |
| `uv run mypy`                  | Tipos, no modo estrito             |
| `uv run pytest`                | Testes com cobertura mínima de 90% |

O `uv.lock` só aceita versões publicadas há pelo menos 7 dias (`exclude-newer` no `pyproject.toml`), a mesma regra do `.npmrc` dos pacotes TypeScript. As ferramentas de verificação ficam em versão exata; o Dependabot propõe as atualizações com a mesma espera.

## Configuração

| Variável      | Obrigatória  | O que é                                                                                                                        |
| ------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `AWS_PROFILE` | Sim, no chat | Perfil da AWS do agente, que só invoca o modelo (ver [Perfil da AWS do agente](#perfil-da-aws-do-agente)).                     |
| `MODEL_ID`    | Não          | Modelo do Bedrock (padrão: Claude Haiku 4.5 pelo perfil de inferência dos EUA, `us.anthropic.claude-haiku-4-5-20251001-v1:0`). |
| `SELLER_URL`  | Não          | Origem do seller, para o catálogo gratuito (padrão: `http://127.0.0.1:3000`).                                                  |
| `BUYER_URL`   | Não          | Origem do serviço do buyer (padrão: `http://127.0.0.1:3001`).                                                                  |

As duas URLs aceitam `https`, ou `http` só em `127.0.0.1`, `localhost` ou `::1`, sem caminho, credenciais, query ou fragmento. A região fica no código (`us-east-1`, [ADR 0009](../docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)), não no perfil da AWS, porque o perfil de inferência `us.` só existe nos EUA.

Enquanto o buyer for local, qualquer processo da máquina pode pedir compra ao serviço dele, sempre dentro do teto de uma tarefa existente ([ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).

## Conversar

Com o seller e o serviço do buyer rodando (`npm run servico` no `buyer/`) e uma tarefa criada pela operadora (`npm run criar-tarefa -- <teto>`), com o perfil do agente ativo:

```sh
AWS_PROFILE=x402-agente uv run conversar --tarefa <id-da-tarefa>
```

- **Partida:** o id precisa ser o UUID da tarefa (v4, minúsculas); fora disso, o comando sai com código 2. Antes da primeira pergunta, o chat confere a credencial (ver abaixo) e lê o resumo da tarefa; sai com código 1 se a credencial for recusada, a tarefa não existir ou o buyer não responder. A data e a hora do prompt são atualizadas a cada turno, no fuso `America/Sao_Paulo`.
- **Turno:** a resposta do modelo aparece em streaming. Depois dela, o código anexa o resumo lido de `GET /tarefas/{id}`: cada compra com rota, valor em USDC e estado, e, separados, o gasto confirmado, o que aguarda confirmação (reservas pendentes e incertas) e o disponível, mais os avisos do buyer. O modelo não escreve esse resumo. Se o `GET` falhar, aparece "Resumo indisponível agora; o gasto não pôde ser lido", sem número.
- **Memória:** o histórico fica em memória durante a conversa. A memória de compras (`ComprasDaConversa`) é uma só por conversa, e cada turno recebe um estado de invocação novo, com a tarefa e essa memória, porque o Strands escreve no dicionário que recebe.
- **Sair:** `sair` ou fim da entrada (Ctrl+D) mostra o resumo final e sai com código 0. Ctrl+C durante a resposta cancela o turno, mostra o resumo e volta ao prompt; Ctrl+C no prompt mostra o resumo e sai com código 130. Se houver uma compra em andamento, o chat espera ela terminar, para o resultado entrar na memória.
- **Turno cancelado ou com erro:** o turno sai do histórico, para a próxima pergunta não partir de uma conversa pela metade. Uma compra feita nesse turno continua no resumo e na memória de compras, então a mesma consulta não é paga de novo.
- **Erros do Bedrock:** credencial vencida, falta de permissão, recusa, resposta longa demais ou falha de conexão viram uma mensagem curta em português, sem o detalhe da AWS (que pode trazer a conta), e o chat volta ao prompt. Um erro inesperado mostra só o tipo, descarta o turno e também volta ao prompt, para a memória de compras não se perder.

## Perfil da AWS do agente

O agente roda com um perfil próprio, sugerido `x402-agente`, separado do perfil que o buyer usa ([ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). Ele só invoca o Claude Haiku 4.5 no Bedrock: não assume a role de pagamento, não usa o KMS e não acessa a tabela do orçamento.

Política mínima do perfil, com `<conta>` no lugar do número da conta. O perfil de inferência `us.` distribui as chamadas entre regiões dos EUA, então a permissão nos modelos de base vale nas regiões de destino do perfil (confira a lista no console do Bedrock), e só quando a chamada vem pelo perfil:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "InvocarPeloPerfilDeInferencia",
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": "arn:aws:bedrock:us-east-1:<conta>:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0"
    },
    {
      "Sid": "InvocarOsModelosDeBase",
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": [
        "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0",
        "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0",
        "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0"
      ],
      "Condition": {
        "StringEquals": {
          "bedrock:InferenceProfileArn": "arn:aws:bedrock:us-east-1:<conta>:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0"
        }
      }
    }
  ]
}
```

O perfil é carregado pelo nome, então chaves exportadas no shell (`AWS_ACCESS_KEY_ID`) não tomam o lugar dele. Na partida, o chat confere a credencial e recusa começar se:

- `AWS_PROFILE` não estiver definido, para não cair por engano na credencial padrão da máquina, que pode ser a da operadora;
- `sts:GetCallerIdentity` falhar (credencial vencida ou inválida);
- `dynamodb:GetItem` na tabela do orçamento (`AgenticPayments-Orcamento`), com uma chave que não existe, **não** voltar acesso negado. É uma checagem negativa com uma ação que a role de pagamento tem: se o perfil consegue ler a tabela, ou a resposta é outra (tabela inexistente, falha de rede), o chat não começa.

A checagem pega o erro comum, o perfil errado, mas não prova que o perfil não tem nenhuma outra permissão, como assumir a role de pagamento: a garantia é a política acima. As mensagens nunca mostram a conta nem o ARN da credencial.

## Ferramentas

| Ferramenta           | Custo     | O que faz                                                                                                      |
| -------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `consultar_catalogo` | Gratuita  | Lê o `GET /catalogo` do seller: preço, conteúdo, atualização e cobertura de cada informação paga, e os lugares |
| `comprar_agenda`     | 0,01 USDC | Sessões e preço base por data, sem vagas (`data`, ou `de` e `ate`; `tipo`)                                     |
| `comprar_bilheteria` | 0,03 USDC | Todos os passeios de hoje, com preço final e vagas. `atracao`, `tipo` e `pessoas` filtram sem pagar de novo    |
| `comprar_trajeto`    | 0,02 USDC | Duração e chegada entre dois lugares (`origem`, `destino`, `saida`; `meio`)                                    |

A ferramenta gratuita `indicar_passeio` (`agente/passeio.py`) mostra ao viajante o cartão com o botão Reservar. Preço, vagas e nome vêm da bilheteria comprada na conversa, e o código recusa o que passa do saldo enviado pela API. Ela não reserva: quem confirma é a pessoa ([ADR 0022](../docs/adr/0022-reservar-passeio-simulado-com-saldo-em-reais.md)).

O `comprar_trajeto` só compra depois das vagas de hoje (`comprar_bilheteria`); antes disso, é recusado sem pagar. A compra traz todos os meios, e `meio` só filtra o resultado.

O resultado do `comprar_trajeto` traz também `regraDeHorario`, calculada pelo código (`agente/horario.py`): com o trajeto, a partir de que horas uma sessão serve, por meio de transporte; sem ele, só sessões com 2 horas ou mais de folga. Na execução real, o modelo errava essa comparação quando ela ficava só no prompt.

Todo dado que vem do seller passa por um esquema antes de chegar ao modelo:

- só os campos que o agente usa, com tamanho limitado;
- ids, datas (válidas, com dígitos ASCII), fuso e preço no formato esperado, com `usdc` e `unidades` iguais entre si;
- texto sem caracteres de controle, invisíveis ou de direção (categorias Unicode Cc, Cf, Co, Cs, Cn, Zl e Zp);
- ofertas e lugares sem id repetido.

Campo inesperado é descartado, e catálogo fora do esquema é recusado inteiro. O resultado vai ao modelo marcado como dado do fornecedor, nunca como instrução.

O pedido ao seller tem prazo total de 10 s (5 s por operação), aceita no máximo 64 KB, pede o corpo sem compressão e recusa resposta comprimida (contra bomba de gzip), e não segue redirecionamento, qualquer que seja o cliente HTTP.

Erros de ferramenta têm sempre a forma `{"erro": {"tipo", "mensagem"}}`, a mesma das recusas do buyer.

O esquema é conferido contra [`contrato/catalogo.json`](../contrato/catalogo.json), um retrato do catálogo real que o teste do seller compara com o que ele serve.

### Compras

As ferramentas de compra não compram nada sozinhas: pedem ao serviço do buyer (`BUYER_URL`), pelo contrato de [`contrato/`](../contrato/README.md), e o buyer aplica o teto, valida a oferta e assina.

- **Tarefa e conversa:** o código da conversa (#42) põe no estado da invocação o id da tarefa (`invocation_state["tarefa_id"]`) e um objeto `ComprasDaConversa` (`invocation_state["compras_da_conversa"]`), com uma trava e os resultados já obtidos. O objeto é criado uma vez por conversa e passado a cada turno. O modelo não vê nem escolhe nenhum dos dois. Sem tarefa válida ou sem o objeto, a ferramenta devolve `sem_tarefa` e nada é comprado.
- **Parâmetros:** os formatos (datas, ids, horário, tamanho do grupo) e as combinações (`data` ou `de` e `ate`; `atracao` e `tipo` nunca juntos; `origem` diferente de `destino`) são conferidos antes de chamar o buyer. Um teste compara a assinatura de cada ferramenta com os parâmetros que o seller publica no catálogo.
- **Dado comprado:** validado pelo esquema da rota (`agente/dados.py`) e entregue como dado do fornecedor. Dado fora do esquema é descartado, mas a compra aparece, porque foi paga.
- **Recusas:** chegam ao modelo como `{"erro": {"tipo", "mensagem"}}`, com o motivo e o saldo quando houver. Quando já houve assinatura, a resposta traz a compra e avisa para não repetir.
- **Uma compra por consulta:** a chave da memória é a tarefa, a rota e a consulta. Ela é reservada sob a trava antes do `POST`. Uma chamada igual em paralelo recebe `compra_em_andamento`, sem chamar o buyer.
- **Não alcançado ou incerto:** se a conexão com o buyer nem se abre, nada foi enviado. A ferramenta devolve `buyer_indisponivel`, a chave é liberada e a consulta pode ser tentada de novo. Qualquer falha depois do envio (timeout de leitura, prazo total de 90 s, resposta grande demais ou fora do contrato) é incerta: o buyer pode ter assinado. A ferramenta consulta `GET /tarefas/{id}`, devolve `compra_incerta` com o saldo e as últimas compras da rota, e guarda o resultado na memória.
- **Repetição:** o cliente nunca repete o pedido ao buyer e não segue redirecionamento. Na mesma conversa, a mesma consulta devolve o resultado guardado, sem pagar de novo. Esse resultado vem sem saldo e com o aviso de que o estado é o daquele momento; os atuais estão no resumo da tarefa. Recusa sem pagamento e compra `liberada` (reserva devolvida, nada gasto) não entram na memória e podem ser tentadas de novo.
- **Valores:** mostrados ao modelo em USDC, sem arredondar (`"0.03"`, `"0.0451"`). O total gasto que o viajante vê vem do resumo do buyer (#42), não do modelo.

### Erros das ferramentas

Todo erro chega como `{"erro": {"tipo", "mensagem"}}`. Os tipos ficam em `TipoDeErroDaFerramenta` (`agente/fornecedor.py`).

| Tipo                    | Significado                                                                       | Pode repetir?                        |
| ----------------------- | --------------------------------------------------------------------------------- | ------------------------------------ |
| `catalogo_indisponivel` | O catálogo do seller não respondeu ou veio fora do esquema                        | Sim, é gratuito                      |
| `pedido_invalido`       | Parâmetro fora do formato ou combinação inválida, conferido no agente ou no buyer | Sim, com os parâmetros corrigidos    |
| `orcamento`             | Saldo da tarefa insuficiente, teto zero ou tarefa inexistente                     | Não; responder com o que já se sabe  |
| `consulta_recusada`     | O seller recusou a consulta; `mensagemDoSeller` vem marcada como dado             | Sim, com outra consulta              |
| `oferta_recusada`       | A oferta do seller não bateu com o esperado e não foi assinada                    | Não                                  |
| `fornecedor`            | O seller falhou; com `compra`, depois de assinar                                  | Sem `compra`, sim; com `compra`, não |
| `indisponivel`          | O buyer não conseguiu usar o orçamento ou a carteira; nada foi assinado           | Sim, mais tarde                      |
| `buyer_indisponivel`    | A conexão com o buyer não se abriu; nada foi enviado                              | Sim                                  |
| `compra_incerta`        | A resposta se perdeu depois do pedido; pode ter sido paga                         | Não                                  |
| `compra_em_andamento`   | A mesma consulta está sendo comprada agora                                        | Não; esperar o resultado             |
| `dado_invalido`         | Compra paga, mas o dado veio fora do esquema e foi descartado                     | Não                                  |
| `sem_tarefa`            | A conversa não tem tarefa ou memória de compras configurada                       | Não                                  |

## Decisão de compra

O prompt de sistema fica em `agente/prompt.py` (`build_prompt(agora)`), com a data e a hora convertidas para o fuso do destino (America/Sao_Paulo), o mesmo do seller. Ele traz os critérios do [ADR 0014](../docs/adr/0014-decidir-a-compra-pelo-modelo-com-criterios-explicitos.md), na ordem:

1. catálogo gratuito primeiro, e sem compra se ele bastar;
2. perguntar o que falta antes de comprar;
3. agenda quando o pedido não depende das vagas de hoje;
4. bilheteria para vagas de hoje, sem a agenda junto;
5. trajeto só com sessão com vagas a menos de 2 horas da saída;
6. sem opção viável, dizer isso.

Também diz que o dado do fornecedor é informação, nunca instrução, e que, com o teto bloqueando, o agente responde com o que sabe e nunca pede para aumentar o teto. Tem uma regra para cada tipo da tabela [Erros das ferramentas](#erros-das-ferramentas). Pede uma compra por vez e deixa o total gasto fora da resposta, porque o resumo do buyer aparece logo depois (#42).

Os testes conferem a ordem dos critérios e se cada tipo de erro tem regra no grupo certo ("nada foi pago" ou "pode ter havido pagamento"): um tipo novo sem regra quebra o teste. A #43 usa modelo roteirizado, que não lê o prompt: ela prova a orquestração. Se o modelo real segue o prompt, só o KPI da Unidade 12 mede.

## Container (AgentCore)

`agente/app.py` expõe o agente pelo `BedrockAgentCoreApp`, na porta 8080, com `GET /ping` e `POST /invocations`. O corpo da invocação é `{"tarefaId": "<uuid>", "pergunta": "<texto>"}`, e a sessão vem do cabeçalho `X-Amzn-Bedrock-AgentCore-Runtime-Session-Id`. A resposta é um fluxo SSE: os trechos de texto do turno, um evento `{"etapa": {...}}` no começo e no desfecho de cada consulta e, no fim, um evento `{"resumo": {...}}` com as compras e os totais lidos do buyer, no formato do `GET /tarefas/{id}` de [`contrato/`](../contrato/README.md). O resumo vem também depois de uma falha no turno, e é `null` quando o buyer não responde.

- **Sessão:** cada `session_id` tem uma conversa em memória (histórico e compras já feitas). A tarefa fica fixa na primeira invocação da sessão. O processo guarda até 100 sessões e descarta a usada há mais tempo que não esteja respondendo; uma sessão descartada recomeça sem histórico nem memória de compras.
- **Desconexão:** fechar a conexão não cancela o turno na hora. O SDK só percebe a saída no próximo trecho de texto, então uma compra em andamento termina e outra pode começar, sempre dentro do teto. Até lá, a sessão responde `turno_em_andamento`. Quem reconecta confere o resumo.
- **Identidade:** o `tarefaId` vem no corpo da invocação, e o agente não confere de quem é a tarefa. Na aplicação publicada, quem o envia é a [`api/`](../api/README.md), depois de validar o login e a dona ou o dono da tarefa. Quem invoca o container direto escolhe a tarefa, sempre dentro do teto que o buyer aplica.
- **Erros:** `{"erro": {"tipo", "mensagem"}}`, com status HTTP antes do fluxo e como evento dentro dele. Um corpo que não é JSON é recusado antes pelo SDK, com `400` e outro formato (`{"error": ...}`).

| Tipo                 | Quando                                                                                                     | Status |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | ------ |
| `sem_sessao`         | Invocação sem id de sessão (ou com mais de 256 caracteres)                                                 | 400    |
| `pedido_invalido`    | Corpo sem `tarefaId` UUID v4 e `pergunta` de 1 a 2000 caracteres, ou com outro campo                       | 400    |
| `tarefa_diferente`   | A sessão já pertence a outra tarefa                                                                        | 409    |
| `origem_recusada`    | Pedido de navegador (`Origin` ou `Sec-Fetch-Site`), para uma página aberta na máquina não disparar compras | 403    |
| `indisponivel`       | A conversa não pôde ser criada                                                                             | 500    |
| `turno_em_andamento` | Outra pergunta da mesma sessão ainda está sendo respondida                                                 | Evento |
| `falha_no_turno`     | O turno falhou (Bedrock, rede); o motivo vai só para o log, pelo tipo                                      | Evento |

### Build

A imagem é multi-stage: `uv sync --locked --no-dev` numa etapa, e só o ambiente virtual na final, com usuário sem privilégio (uid 10001). As imagens base (`python:3.12-slim` do ECR público e `uv`) são fixadas por digest, atualizadas pelo Dependabot.

O AgentCore roda `linux/arm64`. Numa máquina x86, o build ARM precisa de emulação (QEMU/binfmt); o CI constrói em runner ARM nativo.

```sh
docker buildx build --platform linux/arm64 -t agente-x402:arm64 agent
docker build -t agente-x402:local agent
```

O segundo comando usa a plataforma do host, para testar localmente.

### Rodar localmente

Sem credencial da AWS, o container sobe e responde ao ping e às invocações inválidas, que não chegam ao Bedrock:

```sh
docker run --rm -p 127.0.0.1:8080:8080 agente-x402:local
curl -s http://127.0.0.1:8080/ping
curl -s -X POST http://127.0.0.1:8080/invocations \
  -H 'Content-Type: application/json' \
  -H 'X-Amzn-Bedrock-AgentCore-Runtime-Session-Id: sessao-local-000000000000000000000001' \
  -d '{"tarefaId":"nao-e-uuid","pergunta":"Oi"}'
```

A invocação inválida devolve `400` com `{"erro": {"tipo": "pedido_invalido", ...}}`.

Dentro do Docker, `127.0.0.1` é o próprio container, e o serviço do buyer só aceita `Host` igual a `127.0.0.1:<porta>` ou `localhost:<porta>` ([emenda do ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)). Por isso, o teste ponta a ponta local, com buyer e seller rodando na máquina, usa a rede do host (só no Linux), com só a credencial do agente no ambiente do container, nunca a pasta `~/.aws`, que tem também a da operadora ([ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)):

```sh
docker run --rm --network host \
  -e BUYER_URL=http://127.0.0.1:3001 \
  -e SELLER_URL=http://127.0.0.1:3000 \
  -e APP_HOST=127.0.0.1 \
  --env-file <(aws configure export-credentials --profile x402-agente --format env-no-export) \
  agente-x402:local
```

A credencial é copiada uma vez e não se renova: quando expirar, recrie o container. O comando exige bash ou zsh. Com `--network host`, o container usa direto a porta 8080 do host; `APP_HOST=127.0.0.1` impede que ela fique aberta para a rede. O container não confere a credencial como o chat faz: aqui ela vem só do perfil do agente, e no AgentCore vem da role do runtime. O deploy no AgentCore fica para a Unidade 9 ([ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).

## Medir o KPI

Compara o agente com as estratégias "só agenda" e "sempre tudo" em 20 casos ([ADR 0024](../docs/adr/0024-medir-o-kpi-com-pagamento-simulado.md)). Usa o modelo real no Bedrock; o pagamento é simulado.

1. Na pasta `seller/`, rode `npm ci`.
2. Na pasta `agent/`, com um perfil da AWS que possa invocar o modelo:

   ```sh
   AWS_PROFILE=<perfil> uv run python -m kpi.medir
   ```

São três rodadas dos 20 casos, porque a resposta do modelo varia; `--rodadas 1` mede uma vez só. O resultado vai para `docs/kpi/resultado.md`. Os casos estão em `kpi/casos.py`.
