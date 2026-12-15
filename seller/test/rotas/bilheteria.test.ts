import { describe, expect, it } from 'vitest';
import { buildApp, requestPago } from '../apoio.js';
import { ATRACOES } from '../../src/dados/lugares.js';
import type { Bilheteria } from '../../src/rotas/bilheteria.js';

const sabadoAsMeioDia = new Date('2026-12-12T15:00:00Z');
const segundaAsDezoito = new Date('2026-12-14T21:00:00Z');

async function getBilheteria(query: string, agora = sabadoAsMeioDia) {
  const { app } = buildApp(agora);
  const resposta = await requestPago(app, `/bilheteria/cotacoes?${query}`);
  return { resposta, corpo: await resposta.json() };
}

async function getBilheteriaValida(query: string, agora = sabadoAsMeioDia) {
  const { resposta, corpo } = await getBilheteria(query, agora);
  expect(resposta.status).toBe(200);
  return corpo as Bilheteria;
}

async function getErro(query: string) {
  const { resposta, corpo } = await getBilheteria(query);
  const { erro } = corpo as { erro: { codigo: string; mensagem: string } };
  return { status: resposta.status, ...erro };
}

function listHorarios(bilheteria: Bilheteria, id: string) {
  return bilheteria.atracoes
    .find((atracao) => atracao.id === id)
    ?.sessoes.map((sessao) => sessao.horario);
}

describe('GET /bilheteria/cotacoes', () => {
  it('devolve as sessões de hoje com vagas e composição do preço', async () => {
    const bilheteria = await getBilheteriaValida('atracao=barco-baia');
    expect(bilheteria).toMatchObject({
      fonte: 'bilheteria',
      simulado: true,
      atualizadoEm: '2026-12-12T12:00:00-03:00',
      fuso: 'America/Sao_Paulo',
      moeda: 'BRL',
      data: '2026-12-12',
      pessoas: null,
    });
    expect(bilheteria.atracoes).toHaveLength(1);
    expect(bilheteria.atracoes[0]?.sessoes).toEqual([
      {
        horario: '09:00',
        vagas: 0,
        precoBaseCentavos: 14_500,
        taxaDeServicoCentavos: 1_450,
        ajusteCentavos: 0,
        precoFinalCentavos: 15_950,
      },
      expect.objectContaining({ horario: '11:00', vagas: 2, precoFinalCentavos: 15_950 }),
      expect.objectContaining({ horario: '14:30', vagas: 6, precoFinalCentavos: 15_950 }),
      expect.objectContaining({ horario: '16:00', vagas: 8, precoFinalCentavos: 15_950 }),
      expect.objectContaining({ horario: '17:30', vagas: 12, precoFinalCentavos: 18_950 }),
    ]);
  });

  it('não filtra pelo relógio: sessões que já passaram continuam na resposta', async () => {
    const bilheteria = await getBilheteriaValida('atracao=barco-baia', segundaAsDezoito);
    expect(listHorarios(bilheteria, 'barco-baia')).toEqual([
      '09:00',
      '11:00',
      '14:30',
      '16:00',
      '17:30',
    ]);
    expect(bilheteria.atracoes[0]?.sessoes[0]?.precoBaseCentavos).toBe(12_000);
  });

  it('garante o caso do enunciado: barco para 4 pessoas às 14h30 e às 16h', async () => {
    const bilheteria = await getBilheteriaValida('tipo=barco&pessoas=4');
    expect(bilheteria.pessoas).toBe(4);
    expect(listHorarios(bilheteria, 'barco-baia')).toEqual(['14:30', '16:00', '17:30']);
    expect(listHorarios(bilheteria, 'barco-lagoa')).toEqual(['10:00']);
  });

  it('sem atração nem tipo, devolve todas as atrações de hoje', async () => {
    const bilheteria = await getBilheteriaValida('');
    expect(bilheteria.pessoas).toBeNull();
    expect(bilheteria.atracoes.map((atracao) => atracao.id)).toEqual(
      ATRACOES.map((atracao) => atracao.id),
    );
    expect(listHorarios(await getBilheteriaValida('pessoas=6'), 'city-tour')).toEqual(['09:30']);
  });

  it('inclui a sessão com vagas exatamente iguais ao grupo', async () => {
    const bilheteria = await getBilheteriaValida('atracao=barco-lagoa&pessoas=3');
    expect(listHorarios(bilheteria, 'barco-lagoa')).toEqual(['10:00', '15:00']);
  });

  it('aceita o maior grupo permitido', async () => {
    const bilheteria = await getBilheteriaValida('atracao=museu-historico&pessoas=999');
    expect(bilheteria.pessoas).toBe(999);
    expect(bilheteria.atracoes[0]?.sessoes).toEqual([]);
  });

  it('mantém a atração na resposta mesmo sem sessão que comporte o grupo', async () => {
    const bilheteria = await getBilheteriaValida('atracao=museu-arte&pessoas=20');
    expect(bilheteria.atracoes).toEqual([
      { id: 'museu-arte', nome: 'Museu de Arte', tipo: 'museu', sessoes: [] },
    ]);
  });

  it('não tem sessão da oficina em dia de semana', async () => {
    const bilheteria = await getBilheteriaValida('atracao=oficina-frutos-do-mar', segundaAsDezoito);
    expect(bilheteria.atracoes[0]?.sessoes).toEqual([]);
  });

  it('usa a data de Florianópolis perto da meia-noite UTC', async () => {
    const bilheteria = await getBilheteriaValida(
      'atracao=museu-historico',
      new Date('2026-12-13T02:30:00Z'),
    );
    expect(bilheteria.data).toBe('2026-12-12');
    expect(bilheteria.atualizadoEm).toBe('2026-12-12T23:30:00-03:00');
  });

  it.each([
    ['atracao=barco-baia&tipo=barco', 'Informe atracao ou tipo, não os dois.'],
    ['atracao=barco-baia&pessoas=0', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=quatro', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=04', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=%2B4', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=%204', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=4.0', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=1000', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=barco-baia&pessoas=', 'pessoas deve ser um inteiro de 1 a 999.'],
    ['atracao=', 'atracao deve ser o id de uma atração.'],
    [`atracao=${'x'.repeat(65)}`, 'atracao deve ser o id de uma atração.'],
    ['atracao=barco-baia&data=2026-12-13', 'Parâmetro desconhecido: data.'],
    ['atracao=barco-baia&pessoas=4&pessoas=2', 'Parâmetro repetido: pessoas.'],
    ['tipo=show', 'tipo deve ser um de: barco, museu, trilha, city-tour, oficina-gastronomica.'],
  ])('recusa %j com 400 parametros_invalidos', async (query, mensagem) => {
    expect(await getErro(query)).toEqual({ status: 400, codigo: 'parametros_invalidos', mensagem });
  });

  it.each(['atracao=mergulho-ilha', 'atracao=aeroporto', 'atracao=constructor'])(
    'responde 404 para atração inexistente: %s',
    async (query) => {
      expect(await getErro(query)).toMatchObject({ status: 404, codigo: 'atracao_inexistente' });
    },
  );

  it('responde 404 para tipo não coberto, com precedência', async () => {
    expect(await getErro('tipo=mergulho&pessoas=0')).toEqual({
      status: 404,
      codigo: 'tipo_nao_coberto',
      mensagem: 'O tipo mergulho não é coberto.',
    });
  });
});
