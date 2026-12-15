# 0017 — Liquidar pelo facilitador do PayAI

Status: aceita

Data: 2026-12-15

## Contexto

O facilitador confere a autorização assinada pelo buyer, envia a transferência para a Base Sepolia e paga a taxa da rede com ETH de teste próprio. O padrão do projeto era o público `https://x402.org/facilitator`.

Em 15/12/2026, três compras ficaram sem confirmação com ele. O endereço que paga a taxa tinha cerca de 0,0000004 ETH. Depois de receber ETH de um faucet, ele voltou a liquidar, mas o saldo acabou de novo em menos de uma hora, porque o serviço é compartilhado. O buyer se comportou como previsto, mantendo o valor reservado, mas nenhuma demonstração pode depender disso.

## Decisão

O facilitador padrão do seller passa a ser `https://facilitator.payai.network`. `FACILITATOR_URL` continua podendo trocá-lo, sem mudar código.

O protocolo, a rede, a moeda, a carteira e as validações do buyer não mudam.

## Alternativas consideradas

- **Continuar no `x402.org` e abastecer o endereço antes de usar:** o saldo é gasto por qualquer pessoa que use o serviço.
- **Facilitador da Coinbase (CDP):** exige conta e credencial, mais um segredo para guardar.
- **Facilitador próprio:** mais uma carteira para custodiar e abastecer, e mais um serviço para publicar.
- **Trocar de facilitador sozinho numa falha:** reenviar uma autorização que pode já ter sido usada complica a regra de pagamento incerto, sem necessidade para o desafio.

## Consequências

- Não há conta nem segredo novo. Segundo a documentação do PayAI, redes de teste são gratuitas e não exigem cadastro; a rede principal cobra depois de 1.000 créditos por endereço recebedor.
- O facilitador não consegue mudar o valor nem o destinatário, porque os dois estão na assinatura. Ele pode recusar ou atrasar a liquidação, e o buyer continua confirmando gastos só pela blockchain ([ADR 0010](0010-confirmar-gastos-so-pela-blockchain.md)).
- O serviço continua sendo de terceiros: pode sair do ar ou ficar sem ETH. Nesse caso, o `x402.org` é a alternativa por configuração.
