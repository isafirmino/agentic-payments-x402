# 0007 — Receber numa carteira do seller fora do KMS

Status: aceita

Data: 2026-12-12

## Contexto

O seller anuncia um endereço `payTo` no `402`, mas nunca assina nada: ele só recebe. A carteira do buyer precisa assinar sozinha na nuvem, por isso fica no AWS KMS. A questão era se a carteira do seller também deveria ser uma chave KMS criada pelo CDK.

## Decisão

A carteira do seller é **criada pela usuária**, em uma carteira de Ethereum de sua escolha, numa conta só para testes e **separada da carteira do buyer**. O projeto recebe **só o endereço** (`SELLER_PAY_TO`); a chave e a frase de recuperação nunca entram no repositório, em arquivos, prompts ou na conversa com agentes.

## Alternativas consideradas

- **Chave KMS criada pelo CDK, sem `kms:Sign` para ninguém:** elimina o passo manual e a frase de recuperação, mas custa cerca de US$ 1 por mês e não acrescenta segurança a uma carteira que nunca assina.
- **Mesma carteira para buyer e seller:** o USDC andaria em círculo e as evidências de liquidação ficariam confusas.
- **Endereço inventado:** o USDC de teste iria para um endereço que ninguém controla, e não haveria como mostrar o recebimento.

## Consequências

- O seller não precisa de nenhuma permissão de KMS nem de segredo.
- Há um passo manual na Unidade 4: criar a conta e informar o endereço.
- A usuária é responsável por guardar a frase de recuperação; perdê-la só impede movimentar USDC de teste.
- Se o seller precisar movimentar fundos de forma automática, a carteira passa para o KMS e este ADR é substituído.
