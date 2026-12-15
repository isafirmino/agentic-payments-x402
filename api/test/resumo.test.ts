import { describe, expect, it } from 'vitest';
import {
  TAREFA,
  USUARIO,
  buildCabecalhos,
  buildItemDaReserva,
  buildItemDaTarefa,
  createCenario,
} from './apoio.js';

describe('resumo com compra pendente', () => {
  it('mostra o valor reservado separado do gasto', async () => {
    const { app, dynamo } = createCenario();
    dynamo.itens.splice(
      0,
      dynamo.itens.length,
      buildItemDaTarefa(TAREFA, USUARIO, {
        disponivel: 20_000,
        reservado: 10_000,
        gastoConfirmado: 20_000,
      }),
      buildItemDaReserva({ rota: 'agenda', valor: 10_000, estado: 'incerta', hash: undefined }),
    );
    const resposta = await app.request(`/tarefas/${TAREFA}`, { headers: buildCabecalhos() });
    expect(await resposta.json()).toMatchObject({
      teto: '50000',
      disponivel: '20000',
      reservado: '10000',
      gastoConfirmado: '20000',
      compras: [{ rota: 'agenda', valor: '10000', estado: 'incerta' }],
    });
  });
});
