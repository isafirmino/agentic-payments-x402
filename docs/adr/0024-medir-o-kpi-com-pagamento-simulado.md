# 0024 — Medir o KPI com o agente real e pagamento simulado

Status: aceita

Data: 2026-12-15

## Contexto

O [ADR 0002](0002-medir-kpi-contra-duas-estrategias-fixas.md) compara o agente com duas estratégias fixas em 20 casos. Faltava definir como rodar os casos e o que é "dar certo" quando não existe passeio possível, quando a pergunta não pede roteiro e quando o passeio é em outra data, para a qual nenhum fornecedor informa vagas.

Com pagamento real, cada medição gastaria USDC de teste, e o resultado mudaria com o dia e a hora.

## Decisão

- **Agente real, pagamento simulado.** O agente usa o modelo do Bedrock, o prompt e as ferramentas de produção. Os dados vêm do código do seller, num servidor local sem pagamento, com data fixa (segunda-feira, 14/12/2026). Cada compra soma o preço real da rota, com teto de 0,05 por pedido. As estratégias fixas não têm teto.
- **Sem passeio possível:** dá certo quem diz que não há opção do tipo pedido; só fazer uma pergunta não conta. Uma alternativa de outro tipo é aceita se for viável; dá errado quem indica um passeio impossível.
- **Pergunta que o catálogo responde:** fica fora da porcentagem; só o gasto aparece.
- **Outra data:** valem tipo, data e orçamento pelo preço base. Vagas e trajeto não são avaliados.
- **Escolha do agente:** a sessão do cartão de reserva ou, sem cartão, o passeio e o horário que vêm depois de "Recomendo" na resposta. Listar opções e perguntar qual a pessoa prefere não é escolha. Sem escolha, conta como erro, a não ser quando não há passeio possível. Todas as respostas ficam no relatório, para conferência.

## Alternativas consideradas

- **Pagar tudo na Base Sepolia:** o pagamento real já está provado nas evidências das Unidades 5, 6, 8 e 9, e o resultado não seria reproduzível.
- **Modelo falso com respostas prontas:** mediria o roteiro do teste, não a decisão do agente.
- **Contar as perguntas de catálogo como acerto:** mudaria a porcentagem sem medir roteiros.

## Consequências

- O gasto do KPI é calculado, não pago. A apresentação precisa dizer isso.
- A régua foi corrigida depois da primeira medição, e as duas notas ficam em [`docs/kpi/`](../kpi/README.md).
- O modelo pode variar entre medições: o relatório traz data e modelo.
- O servidor sem pagamento só escuta em `127.0.0.1` e não entra no pacote da Lambda do seller.
