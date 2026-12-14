# 0012 — Proteger o teto pela fronteira entre agente e buyer, não pelo IAM da tabela

Status: aceita

Data: 2026-12-14

Substitui em parte o [ADR 0011](0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md): só a decisão sobre as permissões da role de pagamento na tabela. A tabela única e a reserva atômica continuam valendo.

## Contexto

O ADR 0011 previa restringir a role de pagamento com a condição `dynamodb:Attributes`, para que ela não escrevesse `teto` nem `usuarioId`. Na implementação, conferindo a [documentação da AWS](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/specifying-conditions.html), ficou claro que isso não protege o orçamento:

- as condições do DynamoDB limitam quais atributos uma escrita toca, nunca o valor gravado. A role precisa escrever `disponivel` para reservar, e poderia gravar qualquer valor nele, deixando o teto intacto mas sem efeito;
- a role de pagamento tem `kms:Sign`. Com `MessageType: DIGEST`, o KMS assina um hash de 32 bytes sem ver o conteúdo, e nenhuma condição de IAM do `kms:Sign` olha o que é assinado. Quem tem a role assina qualquer pagamento sem passar pela tabela.

Também foi avaliado separar as reservas num serviço próprio (a API da Unidade 7) que emitiria reservas para o buyer. Enquanto o buyer mantiver `kms:Sign`, a separação não impede nada; se a assinatura também for para esse serviço, ele passa a ser o buyer.

## Decisão

- A fronteira de confiança é entre o **agente** (guiado pelo modelo, lê o chat e os dados do seller) e o **buyer** (teto, validação da oferta, reserva e signer no mesmo código). É requisito, a partir da Unidade 6, que o agente rode com uma credencial que não assume a role de pagamento nem acessa a tabela; ele só pede ao buyer uma compra, e a tarefa vem do backend. Hoje, sem agente, a mesma credencial da operadora cria tarefas e assume a role.
- A role de pagamento recebe `GetItem`, `Query` e `UpdateItem` só na tabela do orçamento, sem `PutItem`, `DeleteItem`, `Scan` nem administração da tabela.
- A imutabilidade do teto é garantida pelo código: nenhuma operação do buyer escreve `teto`, com teste. A cada leitura, o buyer confere que `disponivel + reservado + gastoConfirmado = teto` e recusa comprar numa tarefa inconsistente. Isso pega bug e dado corrompido, não uma role comprometida.
- A tarefa é criada pela credencial da operadora; na Unidade 7, pela API.
- Premissa para a Unidade 9, a ser decidida no ADR da troca de trust policy que o ADR 0008 prevê: o buyer vira uma Lambda que é o único principal com `kms:Sign`, e a role passa a confiar só no serviço Lambda. Assinar fora do código que valida e reserva passa a exigir mudar o código ou as políticas, o que pede poder de administrador e fica no CloudTrail.
- A carteira mantém pouco USDC de teste, reabastecido quando precisar: o saldo é um limite que nenhum bug nem credencial comprometida ultrapassa.
- A detecção é pelo CloudTrail: cada `Sign` deve corresponder a uma reserva na tabela.

## Alternativas consideradas

- **Manter `dynamodb:Attributes`:** protege só o atributo `teto`, não o saldo, e adiciona restrições de `ReturnValues` e listas de atributos sem reduzir o risco real.
- **Serviço separado dono das reservas:** não impede nada enquanto quem assina tiver `kms:Sign`.
- **Proteção absoluta contra quem tem `kms:Sign`:** não existe com o KMS, porque ele não vê o conteúdo do que assina.

## Consequências

- As permissões ficam simples. O teste da stack prova que a role não tem `PutItem`, `DeleteItem`, `BatchWriteItem`, `Scan` nem administração da tabela.
- Com `UpdateItem`, a role ainda cria itens (a operação cria o item se ele não existir), reescreve qualquer atributo que não seja chave e pode esvaziar um item com `REMOVE`. Ela consegue, por exemplo, gravar uma tarefa nova. Isso não muda o modelo de ameaça, pelo mesmo motivo do `kms:Sign`; por isso toda escrita do buyer leva condição de existência (`attribute_exists` ou `attribute_not_exists`), para nunca criar item por engano.
- A documentação deixa de dizer que o IAM protege o teto: quem protege é a ausência de qualquer caminho do agente até a tabela e a chave.
- As Unidades 6, 7 e 9 precisam garantir a fronteira: role do agente sem `kms:Sign` e sem acesso à tabela, e `tarefaId` vindo do contexto do backend.
