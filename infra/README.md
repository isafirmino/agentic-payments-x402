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
- **Aplicativo público**, sem segredo, que só aceita código de autorização pela tela de login do Cognito. Os endereços de retorno são locais nesta unidade: `http://localhost:5173/entrar` (tela) e `http://127.0.0.1:8976/entrar` (CLI).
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

A ordem importa, porque o runtime do agente precisa da imagem pronta: primeiro a base com o ECR, depois o envio da imagem, só então `tagAgente`. Se `tagAgente` apontar para uma imagem que não existe, o deploy falha e é desfeito. O passo a passo completo entra com a [#59](https://github.com/isafirmino/agentic-payments-x402/issues/59).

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

`npx cdk destroy` remove a role, a tabela do orçamento e o user pool com os convidados, mas **mantém a chave**, para não trancar por engano o USDC da carteira. Para parar a cobrança, agende a exclusão da chave. O saldo que sobrar fica na carteira: o buyer só paga o seller, pelo preço exato de cada rota (no máximo 0,03 USDC), e não transfere para fora. Como é USDC de teste, aceitar perder o saldo é o caminho esperado. Há 7 dias para cancelar:

```sh
aws kms schedule-key-deletion --key-id <ChaveId> --pending-window-in-days 7
```

O alias `alias/agentic-payments-buyer` é apagado no `cdk destroy`. Um deploy novo cria outra chave, com outro endereço, e o alias passa a apontar para ela. Por isso, guarde o `ChaveId`: depois de um destroy, a carteira antiga só é encontrada por ele.

A stack `CDKToolkit` do bootstrap também fica fora do `cdk destroy`.
