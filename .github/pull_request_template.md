## Descrição

<!-- O que muda e por quê. Foco no "porquê": o "o quê" já está no diff. -->

## Tipo de mudança

- [ ] `feat`: nova funcionalidade
- [ ] `fix`: correção de bug
- [ ] `refactor`: mudança que não altera comportamento observável
- [ ] `test`: adiciona ou corrige teste
- [ ] `docs`: documentação
- [ ] `ci`: pipeline
- [ ] `chore`: manutenção (dependências, configuração etc.)

## Task e spec

<!-- "Closes #N" fecha a task no merge; N é o número da issue usado no nome da branch. -->

Closes #

Unidade: #

<!-- Link para specs/<NN>-<slug>/spec.md. Apague a linha se for uma correção pontual sem spec. -->

Spec:

## Como foi testado

<!-- Comandos dos testes automatizados e passos de verificação manual, incluindo os casos de erro relevantes. -->

## Checklist

- [ ] Título do PR em Conventional Commits (`feat:`, `fix:`, `docs:`...)
- [ ] Self-review do diff feito
- [ ] Testes cobrindo o caminho feliz e os casos de erro relevantes
- [ ] `pr-review` rodado: convenções, arquitetura, correção e segurança, spec
- [ ] Teto validado só no backend; nenhuma assinatura sem validar rede, ativo, destinatário e valor
- [ ] Nenhuma chave, segredo ou credencial no diff ou nos logs
- [ ] Decisão de arquitetura relevante registrada em `docs/adr/`, se aplicável
- [ ] Documentação (README, `docs/`) atualizada, se o comportamento mudou
