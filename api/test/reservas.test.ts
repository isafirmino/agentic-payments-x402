import { describe, expect, it } from 'vitest';
import { LIMITE_DE_RESERVAS, SALDO_INICIAL_CENTAVOS } from '../src/passageiro.js';
import type { Passageiro } from '../src/passageiro.js';
import {
  AGORA,
  OFERTA,
  TAREFA,
  USUARIO,
  buildCabecalhos,
  buildItemDaOferta,
  buildPost,
  createAgenteFalso,
  createCenario,
  getEventos,
} from './apoio.js';

const RESERVAR = `/tarefas/${TAREFA}/reservas`;
const CANCELAR = `/passageiro/reservas/${OFERTA}/cancelamento`;
const PEDIDO = { ofertaId: OFERTA };

function getPassageiroGravado(itens: Record<string, unknown>[]) {
  return itens.find(({ pk }) => pk === `PASSAGEIRO#${USUARIO}`);
}

async function readMotivo(resposta: Response): Promise<string> {
  return ((await resposta.json()) as { erro: { motivo: string } }).erro.motivo;
}

describe('reserva de passeio', () => {
  it('desconta o total calculado da oferta gravada e não cobra duas vezes a mesma oferta', async () => {
    const { app, dynamo } = createCenario();
    const primeira = await app.request(RESERVAR, buildPost(PEDIDO));
    const segunda = await app.request(RESERVAR, buildPost(PEDIDO));
    expect([primeira.status, segunda.status]).toEqual([201, 201]);
    const corpo = (await segunda.json()) as Passageiro;
    expect(corpo.saldoCentavos).toBe(SALDO_INICIAL_CENTAVOS - 52_800);
    expect(corpo.reservas).toHaveLength(1);
    expect(getPassageiroGravado(dynamo.itens)).toMatchObject({ versao: 1, saldoCentavos: 47_200 });
  });

  it('duas reservas ao mesmo tempo não passam do saldo', async () => {
    const { app, dynamo } = createCenario();
    const outra = '2d9d4d5e-3b7d-4bad-9bdd-2b0d7b3dcb6d';
    dynamo.itens.push(buildItemDaOferta({ sk: `OFERTA#${outra}`, atracao: 'barco-lagoa' }));
    const respostas = await Promise.all([
      app.request(RESERVAR, buildPost(PEDIDO)),
      app.request(RESERVAR, buildPost({ ofertaId: outra })),
    ]);
    expect(respostas.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(getPassageiroGravado(dynamo.itens)).toMatchObject({ saldoCentavos: 47_200 });
  });

  it.each([0, 1])(
    'duas reservas ao mesmo tempo que cabem ficam gravadas (versão %i)',
    async (n) => {
      const { app, dynamo } = createCenario();
      const ids = [crypto.randomUUID(), crypto.randomUUID()];
      ids.forEach((id, indice) => {
        const horario = `17:0${String(indice)}`;
        dynamo.itens.push(buildItemDaOferta({ sk: `OFERTA#${id}`, horario, pessoas: 1 }));
      });
      if (n === 1) {
        dynamo.itens.push({
          pk: `PASSAGEIRO#${USUARIO}`,
          sk: 'PASSAGEIRO',
          saldoCentavos: SALDO_INICIAL_CENTAVOS,
          reservas: [],
          versao: 1,
        });
      }
      const respostas = await Promise.all(
        ids.map(async (ofertaId) => app.request(RESERVAR, buildPost({ ofertaId }))),
      );
      expect(respostas.map(({ status }) => status)).toEqual([201, 201]);
      const gravado = getPassageiroGravado(dynamo.itens);
      expect(gravado).toMatchObject({ saldoCentavos: 73_600, versao: n + 2 });
      expect(gravado?.reservas).toHaveLength(2);
    },
  );

  it('não reserva de novo o mesmo passeio e horário por outro cartão, até cancelar', async () => {
    const { app, dynamo } = createCenario();
    const outra = crypto.randomUUID();
    dynamo.itens.push(buildItemDaOferta({ sk: `OFERTA#${outra}`, pessoas: 1 }));
    await app.request(RESERVAR, buildPost(PEDIDO));
    const repetida = await app.request(RESERVAR, buildPost({ ofertaId: outra }));
    expect(await readMotivo(repetida)).toBe('ja_reservado');
    expect(getPassageiroGravado(dynamo.itens)).toMatchObject({ saldoCentavos: 47_200 });
    await app.request(CANCELAR, { method: 'POST', headers: buildCabecalhos() });
    expect((await app.request(RESERVAR, buildPost({ ofertaId: outra }))).status).toBe(201);
  });

  it('cancela, devolve o valor uma vez só e não aceita a mesma oferta de novo', async () => {
    const { app } = createCenario();
    await app.request(RESERVAR, buildPost(PEDIDO));
    for (let vez = 0; vez < 2; vez += 1) {
      const resposta = await app.request(CANCELAR, { method: 'POST', headers: buildCabecalhos() });
      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toMatchObject({
        saldoCentavos: SALDO_INICIAL_CENTAVOS,
        reservas: [{ estado: 'cancelada' }],
      });
    }
    const denovo = await app.request(RESERVAR, buildPost(PEDIDO));
    expect(denovo.status).toBe(409);
    expect(await readMotivo(denovo)).toBe('reserva_cancelada');
  });

  it('recusa passeio que já começou, na reserva e no cancelamento', async () => {
    let agora = AGORA;
    const { app } = createCenario({ agora: () => agora });
    await app.request(RESERVAR, buildPost(PEDIDO));
    agora = new Date('2026-12-14T19:00:00.000Z');
    const cancelar = await app.request(CANCELAR, { method: 'POST', headers: buildCabecalhos() });
    expect(await readMotivo(cancelar)).toBe('oferta_vencida');
    const cenario = createCenario({ agora: () => agora });
    const reservar = await cenario.app.request(RESERVAR, buildPost(PEDIDO));
    expect(await readMotivo(reservar)).toBe('oferta_vencida');
    expect(getPassageiroGravado(cenario.dynamo.itens)).toBeUndefined();
  });

  it('respeita o limite de reservas', async () => {
    const { app, dynamo } = createCenario();
    await app.request(RESERVAR, buildPost(PEDIDO));
    const gravado = getPassageiroGravado(dynamo.itens) as unknown as Passageiro;
    const [reserva] = gravado.reservas;
    Object.assign(gravado, {
      saldoCentavos: SALDO_INICIAL_CENTAVOS,
      reservas: Array.from({ length: LIMITE_DE_RESERVAS }, () => ({
        ...reserva,
        horario: '17:30',
        id: crypto.randomUUID(),
      })),
    });
    const resposta = await app.request(RESERVAR, buildPost(PEDIDO));
    expect(await readMotivo(resposta)).toBe('limite_de_reservas');
    gravado.reservas.forEach((item) => {
      item.data = '2026-12-13';
    });
    expect((await app.request(RESERVAR, buildPost(PEDIDO))).status).toBe(201);
  });

  it.each([
    ['{', 'json'],
    [{}, 'esquema'],
    [{ ofertaId: OFERTA, totalCentavos: 1 }, 'esquema'],
    [{ ofertaId: '../x' }, 'oferta_inexistente'],
  ])('recusa o corpo %j', async (corpo, motivo) => {
    const { app } = createCenario();
    expect(await readMotivo(await app.request(RESERVAR, buildPost(corpo)))).toBe(motivo);
  });

  it.each(['Get', 'Put'] as const)('responde 503 com a tabela fora do ar no %s', async (tipo) => {
    const { app, dynamo } = createCenario();
    dynamo.falhas[tipo] = new Error('fora');
    expect((await app.request(RESERVAR, buildPost(PEDIDO))).status).toBe(503);
  });

  it('não inventa saldo quando o registro está inconsistente', async () => {
    const { app, dynamo, agente } = createCenario();
    dynamo.itens.push({ pk: `PASSAGEIRO#${USUARIO}`, sk: 'PASSAGEIRO', saldoCentavos: -1 });
    const resposta = await app.request('/passageiro', { headers: buildCabecalhos() });
    expect(resposta.status).toBe(503);
    await app.request(`/tarefas/${TAREFA}/mensagens`, buildPost({ pergunta: 'Barco?' }));
    expect(agente.pedidos[0]?.opcoes.body).not.toContain('saldoCentavos');
  });

  it('desiste depois de conflitos seguidos, sem reservar', async () => {
    const { app, dynamo } = createCenario();
    const conflito = new Error('Condição não atendida.');
    conflito.name = 'ConditionalCheckFailedException';
    dynamo.falhas.Put = conflito;
    const resposta = await app.request(RESERVAR, buildPost(PEDIDO));
    expect(await readMotivo(resposta)).toBe('conflito');
  });
});

describe('oferta recomendada pelo agente', () => {
  it('é gravada na tarefa e volta com id e total calculado', async () => {
    const { app, dynamo } = createCenario({}, createAgenteFalso(getEventos('turno_com_oferta')));
    const resposta = await app.request(
      `/tarefas/${TAREFA}/mensagens`,
      buildPost({ pergunta: 'Barco hoje?' }),
    );
    const { oferta } = (await resposta.json()) as { oferta: { id: string; totalCentavos: number } };
    expect(oferta.totalCentavos).toBe(52_800);
    expect(dynamo.itens.some(({ sk }) => sk === `OFERTA#${oferta.id}`)).toBe(true);
    const reservada = await app.request(RESERVAR, buildPost({ ofertaId: oferta.id }));
    expect(reservada.status).toBe(201);
  });

  it('some da resposta, sem derrubar o texto, se não puder ser gravada', async () => {
    const { app, dynamo, linhas } = createCenario(
      {},
      createAgenteFalso(getEventos('turno_com_oferta')),
    );
    dynamo.falhas.Put = new Error('fora');
    const resposta = await app.request(
      `/tarefas/${TAREFA}/mensagens`,
      buildPost({ pergunta: 'Barco hoje?' }),
    );
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).not.toHaveProperty('oferta');
    expect(linhas[0]).toContain('oferta_nao_gravada');
  });
});
