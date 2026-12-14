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

| Ferramenta           | Custo    | O que faz                                                                                                      |
| -------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `consultar_catalogo` | Gratuita | Lê o `GET /catalogo` do seller: preço, conteúdo, atualização e cobertura de cada informação paga, e os lugares |

Todo dado que vem do seller passa por um esquema antes de chegar ao modelo:

- só os campos que o agente usa, com tamanho limitado;
- ids, datas (válidas, com dígitos ASCII), fuso e preço no formato esperado, com `usdc` e `unidades` iguais entre si;
- texto sem caracteres de controle, invisíveis ou de direção (categorias Unicode Cc, Cf, Co, Cs, Cn, Zl e Zp);
- ofertas e lugares sem id repetido.

Campo inesperado é descartado, e catálogo fora do esquema é recusado inteiro. O resultado vai ao modelo marcado como dado do fornecedor, nunca como instrução.

O pedido ao seller tem prazo total de 10 s (5 s por operação), aceita no máximo 64 KB, pede o corpo sem compressão e recusa resposta comprimida (contra bomba de gzip), e não segue redirecionamento, qualquer que seja o cliente HTTP.

Erros de ferramenta têm sempre a forma `{"erro": {"tipo", "mensagem"}}`, a mesma das recusas do buyer.

O esquema é conferido contra [`contrato/catalogo.json`](../contrato/catalogo.json), um retrato do catálogo real que o teste do seller compara com o que ele serve.
