# agent

Agente buyer da Unidade 6 ([`specs/06-agente/spec.md`](../specs/06-agente/spec.md)): conversa com o viajante, consulta o catálogo gratuito do seller e decide quando vale comprar informação paga. As compras passam sempre pelo buyer, num processo separado, que aplica o teto, valida a oferta e assina ([ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)). O pacote não tem código para assinar nem para mexer no orçamento, e precisa rodar com uma credencial da AWS separada da do buyer, que só invoca o modelo no Bedrock e não assume a role de pagamento nem acessa a tabela ([ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)). O perfil dedicado e a verificação dessa credencial entram com o chat (#42).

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

| Variável     | Obrigatória | O que é                                                                                                                        |
| ------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `MODEL_ID`   | Não         | Modelo do Bedrock (padrão: Claude Haiku 4.5 pelo perfil de inferência dos EUA, `us.anthropic.claude-haiku-4-5-20251001-v1:0`). |
| `SELLER_URL` | Não         | Origem do seller, para o catálogo gratuito (padrão: `http://127.0.0.1:3000`).                                                  |
| `BUYER_URL`  | Não         | Origem do serviço do buyer (padrão: `http://127.0.0.1:3001`).                                                                  |

As duas URLs aceitam `https`, ou `http` só em `127.0.0.1`, `localhost` ou `::1`, sem caminho, credenciais, query ou fragmento. A região fica no código (`us-east-1`, [ADR 0009](../docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)), não no perfil da AWS, porque o perfil de inferência `us.` só existe nos EUA.

Enquanto o buyer for local, qualquer processo da máquina pode pedir compra ao serviço dele, sempre dentro do teto de uma tarefa existente ([ADR 0013](../docs/adr/0013-separar-agente-e-buyer-por-contrato-http.md)).

## Ferramentas

| Ferramenta           | Custo     | O que faz                                                                                                      |
| -------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `consultar_catalogo` | Gratuita  | Lê o `GET /catalogo` do seller: preço, conteúdo, atualização e cobertura de cada informação paga, e os lugares |
| `comprar_agenda`     | 0,01 USDC | Sessões e preço base por data, sem vagas (`data`, ou `de` e `ate`; `tipo`)                                     |
| `comprar_bilheteria` | 0,03 USDC | Sessões de hoje com preço final e vagas (`atracao` ou `tipo`; `pessoas`)                                       |
| `comprar_trajeto`    | 0,02 USDC | Duração e chegada entre dois lugares (`origem`, `destino`, `saida`; `meio`)                                    |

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
- **Parâmetros:** os formatos (datas, ids, horário, tamanho do grupo) e as combinações (`data` ou `de` e `ate`; `atracao` ou `tipo`; `origem` diferente de `destino`) são conferidos antes de chamar o buyer. Um teste compara a assinatura de cada ferramenta com os parâmetros que o seller publica no catálogo.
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
