# infra

Infraestrutura em AWS CDK (TypeScript) com cdk-nag (`AwsSolutionsChecks`) registrado como plugin de validação: achado sem justificativa quebra o `cdk synth`. Deploy só manual, pelo terminal ([ADR 0004](../docs/adr/0004-exigir-checks-sem-aprovacao-obrigatoria.md)).

| Comando         | O que faz                                                           |
| --------------- | ------------------------------------------------------------------- |
| `npm ci`        | Instala exatamente o lockfile, sem scripts de instalação (`.npmrc`) |
| `npm run check` | Formatação, lint, tipos, testes com cobertura mínima de 80% e synth |
| `npm run synth` | Gera o CloudFormation em `cdk.out/`                                 |

A stack `AgenticPayments` ainda está vazia; os recursos chegam nas unidades seguintes.
