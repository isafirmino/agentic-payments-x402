# infra

Infraestrutura em AWS CDK (TypeScript) com cdk-nag (`AwsSolutionsChecks`) registrado como plugin de validação: achado sem justificativa quebra o `cdk synth`. Deploy só manual, pelo terminal ([ADR 0004](../docs/adr/0004-exigir-checks-sem-aprovacao-obrigatoria.md)), na região `us-east-1` da conta do Desafio 1 ([ADR 0009](../docs/adr/0009-usar-us-east-1-na-conta-do-desafio-1.md)).

| Comando         | O que faz                                                           |
| --------------- | ------------------------------------------------------------------- |
| `npm ci`        | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run check` | Formatação, lint, tipos, testes com cobertura mínima de 80% e synth |
| `npm run synth` | Gera o CloudFormation em `cdk.out/`                                 |

## O que a stack cria

Stack `AgenticPayments`, com a tag `projeto=agentic-payments-x402` em todos os recursos.

**Carteira do buyer** ([ADR 0008](../docs/adr/0008-custodiar-a-chave-do-buyer-no-kms.md)):

- **Chave KMS** `ECC_SECG_P256K1` de assinatura, alias `alias/agentic-payments-buyer`. A chave privada nunca sai do KMS. A chave fica retida num `cdk destroy` e, quando a exclusão é agendada, há 7 dias para cancelar. Custa cerca de US$ 1 por mês enquanto existir.
- **Key policy:**
  - a conta só administra a chave e lê a chave pública;
  - `kms:Sign` é permitido só à role `AgenticPayments-Pagamento`;
  - um `Deny` explícito bloqueia `kms:Sign` para qualquer outro principal, mesmo que ele tenha `kms:Sign` ou `kms:*` por IAM.

  Limite: quem administra a conta consegue reescrever a key policy (`kms:PutKeyPolicy`) ou a trust policy da role (`iam:UpdateAssumeRolePolicy`) e só então assinar. A conta precisa manter `kms:PutKeyPolicy`, senão a chave fica sem administração possível. Essas mudanças aparecem no CloudTrail como `PutKeyPolicy` e `UpdateAssumeRolePolicy`.

- **Role `AgenticPayments-Pagamento`:**
  - sessão de até 1 hora;
  - confia só na role do login SSO informada em `-c pagadorLocal=<ARN>`. Todas as pessoas com o mesmo conjunto de permissões nessa conta usam essa role; na conta do desafio, é só a usuária;
  - sem esse contexto, nenhuma pessoa consegue assumir a role;
  - com a aplicação publicada, é a role da Lambda do buyer. Um `Deny` impede que outra Lambda assine com ela ([ADR 0020](../docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)).

**Orçamento do buyer** ([ADR 0011](../docs/adr/0011-guardar-o-orcamento-em-tabela-unica-com-reserva-atomica.md), [ADR 0012](../docs/adr/0012-proteger-o-teto-pela-fronteira-entre-agente-e-buyer.md)):

- **Tabela DynamoDB** `AgenticPayments-Orcamento`, com chave `pk`/`sk`, tarefas e reservas na mesma partição. Cobrança sob demanda, sem custo parada. Itens expiram 90 dias depois pelo TTL em `expiraEm`. Sem point-in-time recovery: são dados de teste, e a evidência fica no repositório. A tabela é apagada num `cdk destroy`.
- **Permissões da role de pagamento:** `GetItem`, `Query` e `UpdateItem` só nessa tabela, sem `PutItem`, `DeleteItem`, `Scan` nem administração. As tarefas são criadas pela sua credencial.

**Acesso dos convidados** ([ADR 0016](../docs/adr/0016-entrar-com-cognito-por-convite-e-mfa.md)):

- **User pool do Cognito** sem cadastro público, com login por e-mail, senha de 12 caracteres ou mais e MFA opcional por aplicativo autenticador ([ADR 0019](../docs/adr/0019-tornar-mfa-opcional-no-cognito.md)). É apagado num `cdk destroy`, com os usuários.
- **Aplicativo público**, sem segredo, que aceita e-mail e senha enviados pela página da Astra ([ADR 0023](../docs/adr/0023-entrar-pelo-cartao-da-astra-direto-no-cognito.md)) e, para a CLI, código de autorização pela tela do Cognito, com retorno em `http://127.0.0.1:8976/entrar`.
- **Domínio da tela de login:** `agentic-payments-x402`, único na região. Se já estiver em uso, o deploy falha; escolha outro com `-c dominioDeAcesso=<prefixo>` em todo `diff` e `deploy`, sempre o mesmo. Sem ele, o CDK volta ao domínio padrão, e a troca de domínio num user pool existente tende a falhar e desfazer o deploy inteiro. Para trocar de propósito, remova o domínio antes, num deploy separado.

**Aplicação** ([ADR 0020](../docs/adr/0020-publicar-servicos-com-function-urls-e-agentcore.md)), criada só com os contextos indicados:

| Parte            | Contexto                    | O que é                                                                               | Permissões                                                  |
| ---------------- | --------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Imagem do agente | nenhum                      | Repositório ECR `agentic-payments-agente`, com tags imutáveis e as 10 últimas imagens | —                                                           |
| Seller           | `sellerPayTo`               | Lambda com URL pública, sem login                                                     | Só os próprios logs                                         |
| Buyer            | `sellerPayTo`               | Lambda com URL que exige assinatura IAM                                               | Role de pagamento: tabela do orçamento e `kms:Sign`         |
| Agente           | `sellerPayTo` e `tagAgente` | Runtime do Bedrock AgentCore com a imagem do ECR                                      | Modelo, imagem, logs e a URL do buyer; sem KMS nem DynamoDB |
| API              | `sellerPayTo` e `tagAgente` | Lambda com URL pública, que confere o login do Cognito                                | Criar e ler tarefas, chamar o agente; sem KMS               |

Use sempre os mesmos contextos: um deploy sem `sellerPayTo` ou `tagAgente` **remove** a parte que dependia dele. Antes de cada deploy da aplicação, gere os bundles das Lambdas com `npm run bundles`: o synth só confere se eles existem, não se estão atualizados.

A ordem importa, porque o runtime do agente precisa da imagem pronta: primeiro a base com o ECR, depois o envio da imagem, só então `tagAgente`. Se `tagAgente` apontar para uma imagem que não existe, o deploy falha e é desfeito. O passo a passo está em [Publicar a aplicação](#publicar-a-aplicação).

## Deploy manual

Os comandos abaixo são executados por uma pessoa, no terminal, dentro de `infra/`. O CI nunca os executa. Os valores entre `<>` são da sua conta e **não vão para o Git**.

1. **Entrar com o SSO.** Abre o navegador e cria credenciais temporárias:

   ```sh
   aws sso login --profile <seu-perfil>
   export AWS_PROFILE=<seu-perfil>
   ```

2. **Descobrir o nome da role do seu login.** Só leitura. A saída tem a forma `arn:aws:sts::<conta>:assumed-role/AWSReservedSSO_<permissão>_<sufixo>/<você>`; o nome da role é a parte `AWSReservedSSO_...`:

   ```sh
   aws sts get-caller-identity --query Arn --output text
   ```

3. **Obter o ARN completo dessa role.** Só leitura. Inclui o caminho `aws-reserved/sso.amazonaws.com/`, que a saída anterior não mostra:

   ```sh
   aws iam list-roles --path-prefix /aws-reserved/sso.amazonaws.com/ \
     --query "Roles[?RoleName=='<nome-da-role>'].Arn" --output text
   ```

   Se as atribuições do SSO forem recriadas, o sufixo muda. Para não depender dele, troque só o sufixo final por `*`, mantendo o nome completo da permissão: `AWSReservedSSO_<permissão>_*` (por exemplo, `AWSReservedSSO_AdministratorAccess_*`), como recomenda a documentação do IAM Identity Center. Curinga em outra parte do nome é recusado.

4. **Conferir o que muda.** Só leitura. Mostra os recursos e as permissões de IAM que serão criados:

   ```sh
   npx cdk diff -c pagadorLocal=<ARN-da-role> [-c dominioDeAcesso=<prefixo>]
   ```

5. **Implantar.** Cria a chave, que começa a ser cobrada, a role, a tabela do orçamento, que só cobra por uso, e o user pool dos convidados. O CDK pede confirmação das mudanças de IAM:

   ```sh
   npx cdk deploy -c pagadorLocal=<ARN-da-role> [-c dominioDeAcesso=<prefixo>]
   ```

   O buyer encontra a chave pelo alias e a role pelo nome, sem configuração. Guarde o `ChaveId` fora do Git: depois de um `cdk destroy`, é por ele que se recupera a carteira antiga.

Implantar sem `-c pagadorLocal` não deixa nenhuma pessoa assumir a role: sem a aplicação, a trust policy tem só um `Deny`; com ela, confia só no Lambda. Para voltar a comprar pela sua máquina, implante de novo com o contexto.

## Publicar a aplicação

Coloca seller, buyer, agente e API na AWS, por cima da base do passo a passo anterior. Precisa de Docker. Os valores ficam só em variáveis do terminal: se fechá-lo, repita a preparação.

1. **Preparar o terminal**, na pasta `infra/`, com o perfil SSO ativo. `PAGADOR` é o mesmo ARN do deploy da base. Se você usou `dominioDeAcesso` nela, acrescente `-c dominioDeAcesso=<prefixo>` em todos os comandos `cdk` abaixo:

   ```sh
   export AWS_PROFILE=<seu-perfil>
   PAGADOR='<ARN-da-role-do-seu-login>'
   SELLER_PAY_TO=<endereço da carteira do seller>
   npm ci
   npm run bundles
   ```

2. **Seller, buyer e repositório da imagem.** O diff não pode mostrar troca nem remoção da chave, da tabela ou do user pool. Se mostrar, pare:

   ```sh
   npx cdk diff -c pagadorLocal="$PAGADOR" -c sellerPayTo="$SELLER_PAY_TO"
   npx cdk deploy -c pagadorLocal="$PAGADOR" -c sellerPayTo="$SELLER_PAY_TO"
   ```

3. **Imagem do agente.** O AgentCore só roda `linux/arm64`. Num computador Intel ou AMD, ative a emulação antes; vale até reiniciar a máquina:

   ```sh
   docker run --privileged --rm tonistiigi/binfmt --install arm64
   ```

   Depois, construa e envie. A tag é o commit atual, e o repositório não aceita a mesma tag duas vezes:

   ```sh
   TAG=$(git rev-parse --short HEAD)
   REPOSITORIO=$(aws cloudformation describe-stacks --region us-east-1 --stack-name AgenticPayments \
     --query "Stacks[0].Outputs[?starts_with(OutputKey,'ImagemDoAgenteUri')].OutputValue" --output text)
   aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin "${REPOSITORIO%%/*}"
   docker buildx build --platform linux/arm64 --provenance=false -t "$REPOSITORIO:$TAG" --push ../agent
   ```

4. **Agente e API:**

   ```sh
   npx cdk deploy -c pagadorLocal="$PAGADOR" -c sellerPayTo="$SELLER_PAY_TO" -c tagAgente="$TAG"
   ```

5. **Usar.** Com nenhum serviço ligado na sua máquina, entre pela CLI ([`api/`](../api/README.md#cli)) ou pela tela ([`frontend/`](../frontend/README.md)), com as saídas `ApiUrl`, `UrlDeLogin` e `AplicativoId` do deploy. A tela é a única parte que roda na sua máquina.

6. **Fechar a role de pagamento.** Quando não precisar mais comprar com o buyer local, implante sem `pagadorLocal`. Daí em diante, só a Lambda do buyer assina:

   ```sh
   npx cdk deploy -c sellerPayTo="$SELLER_PAY_TO" -c tagAgente="$TAG"
   ```

**Publicar uma versão nova:** repita do passo 1 ao 4. O agente e a API trocam um contrato e sobem juntos no passo 4. Sem mudança no `agent/`, use no passo 4 a tag que já está publicada e pule o 3.

**Se algo falhar:**

| Sintoma                                             | O que ver                                                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Deploy falha com "role cannot be assumed by Lambda" | A permissão nova ainda está se espalhando: repita o deploy                                             |
| Deploy falha no runtime do agente                   | A tag existe no ECR e a imagem é `arm64`?                                                              |
| A tela mostra erro de rede ou CORS                  | Logs de `/aws/lambda/AgenticPayments-Api`: quando a função cai, a resposta sai sem o cabeçalho de CORS |
| O agente não responde                               | Logs em `/aws/bedrock-agentcore/runtimes/agentic_payments_agente-…`                                    |
| Compra sem confirmação                              | Logs de `/aws/lambda/AgenticPayments-Buyer` e o [gás do facilitador](../seller/README.md)              |

Limite conhecido: o seller é público e divide com a API e o buyer a cota de execuções simultâneas da conta. Um pico nele pode deixar os outros esperando.

## Supressões do cdk-nag

Cada achado aceito está justificado no código, ao lado do recurso. Um achado novo quebra o synth.

| Regra                            | Onde                | Motivo                                                                                                                                     |
| -------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `AwsSolutions-KMS5`              | Chave da carteira   | Chave assimétrica não tem rotação automática, e trocar a chave muda o endereço da carteira                                                 |
| `AwsSolutions-DDB3`              | Tabela do orçamento | Dados de teste que expiram; a recuperação pontual custaria sem benefício                                                                   |
| `AwsSolutions-COG2`              | User pool           | Acesso só por convite; MFA opcional para reduzir o atrito na demonstração ([ADR 0019](../docs/adr/0019-tornar-mfa-opcional-no-cognito.md)) |
| `AwsSolutions-COG8`              | User pool           | O plano Plus cobra por usuário                                                                                                             |
| `AwsSolutions-L1`                | As três Lambdas     | Node 24 LTS é a versão do projeto inteiro                                                                                                  |
| `AwsSolutions-IAM5` em `*`       | Role do agente      | `ecr:GetAuthorizationToken` não aceita restrição por recurso                                                                               |
| `AwsSolutions-IAM5` nos logs (3) | Role do agente      | O AgentCore cria o grupo e os fluxos de log com nomes que só existem depois do deploy                                                      |

As da role do agente valem só para o recurso citado: outro curinga na mesma role volta a quebrar o synth.

## Convidar uma pessoa

Comandos da operadora, com o perfil SSO ativo. Os ids saem no fim do deploy, nas saídas cujo nome contém `UserPoolId`, `AplicativoId` e `UrlDeLogin`; não são segredos, mas ficam fora do Git.

1. **Convidar.** O Cognito manda a senha provisória por e-mail, válida por 7 dias:

   ```sh
   aws cognito-idp admin-create-user --region us-east-1 --user-pool-id <UserPoolId> \
     --username <e-mail> --user-attributes Name=email,Value=<e-mail> Name=email_verified,Value=true \
     --desired-delivery-mediums EMAIL --query User.UserStatus
   ```

2. **Primeiro acesso.** O e-mail do Cognito não traz o endereço do login: avise a pessoa para entrar pela CLI (`api/`, #48) ou pela tela (Unidade 8). Ela entra com a senha provisória e escolhe outra (o autenticador é opcional).

3. **Senha provisória vencida:** gere outra:

   ```sh
   aws cognito-idp admin-create-user --region us-east-1 --user-pool-id <UserPoolId> \
     --username <e-mail> --message-action RESEND \
     --desired-delivery-mediums EMAIL --query User.UserStatus
   ```

4. **Remover o acesso.** Impede novos logins e renovações. Um access token já emitido ainda vale até vencer, em no máximo 1 hora:

   ```sh
   aws cognito-idp admin-user-global-sign-out --region us-east-1 --user-pool-id <UserPoolId> --username <e-mail>
   aws cognito-idp admin-delete-user --region us-east-1 --user-pool-id <UserPoolId> --username <e-mail>
   ```

   É também o caminho para quem perdeu o autenticador: remova e convide de novo. A pessoa recebe outra identidade e perde o acesso às tarefas antigas.

## Limpeza no fim do desafio

Antes de remover, guarde no repositório as evidências que faltarem: os logs e a tabela serão apagados.

1. **Remover a stack.** Apaga as Lambdas, o agente, a API, o repositório com as imagens, a role, a tabela e o user pool com os convidados. Não precisa de contexto:

   ```sh
   npx cdk destroy
   ```

2. **Agendar a exclusão da chave.** Ela é mantida de propósito, para não trancar por engano o USDC da carteira, e custa cerca de US$ 1 por mês até ser excluída. O saldo que sobrar fica na carteira: o buyer só paga o seller e não transfere para fora. Como é USDC de teste, aceitar perdê-lo é o caminho esperado. Há 7 dias para cancelar:

   ```sh
   aws kms schedule-key-deletion --region us-east-1 --key-id <ChaveId> --pending-window-in-days 7
   ```

3. **Apagar os logs do agente.** O AgentCore cria o grupo fora da stack. Liste e apague cada um:

   ```sh
   aws logs describe-log-groups --region us-east-1 \
     --log-group-name-prefix /aws/bedrock-agentcore/runtimes/agentic_payments_agente \
     --query 'logGroups[].logGroupName' --output text
   aws logs delete-log-group --region us-east-1 --log-group-name <nome>
   ```

4. **Conferir.** O primeiro comando deve dizer que a stack não existe, e o segundo, mostrar `PendingDeletion`:

   ```sh
   aws cloudformation describe-stacks --region us-east-1 --stack-name AgenticPayments
   aws kms describe-key --region us-east-1 --key-id <ChaveId> --query KeyMetadata.KeyState --output text
   ```

O alias `alias/agentic-payments-buyer` é apagado no `cdk destroy`. Um deploy novo cria outra chave, com outro endereço, e o alias passa a apontar para ela. Por isso, guarde o `ChaveId`: depois de um destroy, a carteira antiga só é encontrada por ele.

**Fora da stack:** a `CDKToolkit`, do bootstrap, e o bucket dela, com os bundles enviados, ficam na conta. Ela é compartilhada com outros projetos CDK da conta, como o do Desafio 1: não a apague sem conferir. O perfil local do agente (`x402-agente`) e a role dele, criados à mão na [Unidade 6](../agent/README.md#perfil-da-aws-do-agente), também são removidos à mão.
