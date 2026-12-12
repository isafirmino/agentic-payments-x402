# 0006 — Fixar os dados do seller em grade semanal relativa a hoje

Status: aceita

Data: 2026-12-12

## Contexto

Os dados do seller são fictícios. O KPI compara três estratégias nos mesmos 20 casos, e os cenários obrigatórios falam em "hoje" e "na próxima semana". Os resultados precisam ser reproduzíveis e a demo precisa funcionar em qualquer dia e horário. O agente compra informação, não ingressos, então nada muda com as compras.

## Decisão

Os dados ficam **no código**, tipados e versionados, numa **grade semanal que se repete**: cada dia da semana tem sempre as mesmas sessões, preços e vagas (por exemplo, todo sábado é igual a qualquer outro sábado), e as datas são calculadas a partir de hoje no fuso `America/Sao_Paulo`, com cobertura de 14 dias. A bilheteria **não filtra pelo relógio**: o horário relevante é o informado pelo viajante.

## Alternativas consideradas

- **DynamoDB com script de carga:** acrescenta custo, permissão IAM e um caminho de alteração fora do PR, sem benefício, porque os dados nunca mudam durante o uso.
- **Datas fixas (por exemplo, 2027-01-15):** o cenário "hoje" quebraria ou exigiria simular a data na demo.
- **Bilheteria que esconde sessões já iniciadas:** a demo do barco quebraria depois das 16h.

## Consequências

- Mesmo dia da semana, mesmo resultado: os casos do KPI são reproduzíveis.
- "Hoje" é injetável, e os testes não dependem do relógio.
- Toda mudança nos dados passa por PR e por revisão.
- Se o projeto passar a vender ingressos (vagas que diminuem), os dados precisam de armazenamento com escrita e este ADR é substituído.
