import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getAtualizadoEm } from '../../src/rotas/agenda.js';
import type { Agenda } from '../../src/rotas/agenda.js';

const config = {
  payTo: '0x1111111111111111111111111111111111111111' as const,
  facilitatorUrl: 'https://x402.org/facilitator',
  porta: 3000,
};

const sabadoAsMeioDia = new Date('2026-12-12T15:00:00Z');

async function getAgenda(query: string, agora = sabadoAsMeioDia) {
  const app = createApp({ config, escreverLog: () => undefined, agora: () => agora });
  const resposta = await app.request(`/agenda/cotacoes?${query}`);
  return { resposta, corpo: await resposta.json() };
}

async function getAgendaValida(query: string) {
  const { resposta, corpo } = await getAgenda(query);
  expect(resposta.status).toBe(200);
  return corpo as Agenda;
}

async function getErro(query: string) {
  const { resposta, corpo } = await getAgenda(query);
  const { erro } = corpo as { erro: { codigo: string; mensagem: string } };
  return { status: resposta.status, ...erro };
}

function findAtracao(agenda: Agenda, data: string, id: string) {
  return agenda.datas.find((dia) => dia.data === data)?.atracoes.find((a) => a.id === id);
}

describe('GET /agenda/cotacoes', () => {
  it('devolve sessões e preço base de um dia, identificados como simulados', async () => {
    const agenda = await getAgendaValida('data=2026-12-12');
    expect(agenda).toMatchObject({
      fonte: 'agenda',
      simulado: true,
      atualizadoEm: '2026-12-12T06:00:00-03:00',
      fuso: 'America/Sao_Paulo',
      moeda: 'BRL',
    });
    expect(agenda.datas.map((dia) => dia.data)).toEqual(['2026-12-12']);
    expect(findAtracao(agenda, '2026-12-12', 'barco-baia')).toEqual({
      id: 'barco-baia',
      nome: 'Passeio de barco pela baía',
      tipo: 'barco',
      precoBaseCentavos: 14_500,
      sessoes: [
        { horario: '09:00' },
        { horario: '11:00' },
        { horario: '14:30' },
        { horario: '16:00' },
        { horario: '17:30' },
      ],
    });
  });

  it('nunca devolve vagas nem ajuste da sessão', async () => {
    const { corpo } = await getAgenda('de=2026-12-12&ate=2026-12-25');
    const texto = JSON.stringify(corpo);
    expect(texto).not.toMatch(/"vagas"\s*:/);
    expect(texto).not.toMatch(/"ajusteCentavos"\s*:/);
  });

  it('usa o preço de dia de semana e omite atração sem sessão no dia', async () => {
    const agenda = await getAgendaValida('de=2026-12-14&ate=2026-12-15');
    expect(agenda.datas.map((dia) => dia.data)).toEqual(['2026-12-14', '2026-12-15']);
    expect(findAtracao(agenda, '2026-12-14', 'barco-baia')?.precoBaseCentavos).toBe(12_000);
    expect(findAtracao(agenda, '2026-12-14', 'oficina-frutos-do-mar')).toBeUndefined();
    expect(findAtracao(agenda, '2026-12-12', 'oficina-frutos-do-mar')).toBeUndefined();
  });

  it('inclui a oficina no fim de semana', async () => {
    const agenda = await getAgendaValida('data=2026-12-13');
    expect(findAtracao(agenda, '2026-12-13', 'oficina-frutos-do-mar')?.sessoes).toEqual([
      { horario: '18:00' },
    ]);
  });

  it('cobre os 14 dias a partir de hoje', async () => {
    const agenda = await getAgendaValida('de=2026-12-12&ate=2026-12-25');
    expect(agenda.datas).toHaveLength(14);
  });

  it('filtra por tipo', async () => {
    const agenda = await getAgendaValida('data=2026-12-14&tipo=museu');
    expect(agenda.datas[0]?.atracoes.map((atracao) => atracao.id)).toEqual([
      'museu-historico',
      'museu-arte',
    ]);
  });

  it('marca a atualização do dia anterior antes das 6h', () => {
    expect(getAtualizadoEm(new Date('2026-12-12T08:59:00Z'))).toBe('2026-12-11T06:00:00-03:00');
    expect(getAtualizadoEm(new Date('2026-12-12T09:00:00Z'))).toBe('2026-12-12T06:00:00-03:00');
  });

  it.each([
    ['', 'Informe data ou o intervalo de e ate.'],
    ['tipo=barco', 'Informe data ou o intervalo de e ate.'],
    ['de=2026-12-12', 'Informe data ou o intervalo de e ate.'],
    ['data=2026-12-12&de=2026-12-12&ate=2026-12-13', 'Informe data ou o intervalo de e ate.'],
    ['data=amanha', 'data deve ser uma data AAAA-MM-DD.'],
    ['data=2026-12-12&cidade=floripa', 'Parâmetro desconhecido: cidade.'],
    ['data=2026-02-30', 'data não é uma data do calendário.'],
    ['data=2026-13-45', 'data não é uma data do calendário.'],
    ['data=2026-12-12&data=2099-01-01', 'Parâmetro repetido: data.'],
    ['data=2026-12-12&data=', 'Parâmetro repetido: data.'],
    ['data=2026-12-12&tipo=barco&tipo=mergulho', 'Parâmetro repetido: tipo.'],
    ['tipo=mergulho&tipo=barco&data=2026-12-12', 'Parâmetro repetido: tipo.'],
  ])('recusa %j com 400 parametros_invalidos', async (query, mensagem) => {
    expect(await getErro(query)).toEqual({ status: 400, codigo: 'parametros_invalidos', mensagem });
  });

  it.each(['data=2026-12-11', 'data=2026-12-26', 'de=2026-12-20&ate=2026-12-26'])(
    'recusa %j fora da cobertura com 400',
    async (query) => {
      expect(await getErro(query)).toEqual({
        status: 400,
        codigo: 'data_fora_da_cobertura',
        mensagem: 'A agenda cobre de 2026-12-12 a 2026-12-25.',
      });
    },
  );

  it('recusa intervalo invertido', async () => {
    expect(await getErro('de=2026-12-15&ate=2026-12-14')).toMatchObject({
      status: 400,
      codigo: 'intervalo_invalido',
    });
  });

  it('dá precedência ao tipo não coberto sobre os demais erros de parâmetro', async () => {
    expect(await getErro('tipo=mergulho')).toMatchObject({
      status: 404,
      codigo: 'tipo_nao_coberto',
    });
    expect(await getErro('tipo=mergulho&cidade=floripa')).toMatchObject({
      status: 404,
      codigo: 'tipo_nao_coberto',
    });
  });

  it('responde 404 para tipo conhecido mas não coberto', async () => {
    expect(await getErro('data=2026-12-12&tipo=mergulho')).toEqual({
      status: 404,
      codigo: 'tipo_nao_coberto',
      mensagem: 'O tipo mergulho não é coberto.',
    });
  });
});
