import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Mobilidade } from '../../src/rotas/mobilidade.js';

const config = {
  payTo: '0x1111111111111111111111111111111111111111' as const,
  facilitatorUrl: 'https://x402.org/facilitator',
  porta: 3000,
};

const agora = new Date('2026-12-12T15:00:00Z');

async function getMobilidade(query: string) {
  const app = createApp({ config, escreverLog: () => undefined, agora: () => agora });
  const resposta = await app.request(`/mobilidade/tempo-de-trajeto?${query}`);
  return { resposta, corpo: await resposta.json() };
}

async function getErro(query: string) {
  const { resposta, corpo } = await getMobilidade(query);
  const { erro } = corpo as { erro: { codigo: string; mensagem: string } };
  return { status: resposta.status, ...erro };
}

describe('GET /mobilidade/tempo-de-trajeto', () => {
  it('devolve o tempo do museu ao barco às 14h, identificado como simulado', async () => {
    const { resposta, corpo } = await getMobilidade(
      'origem=museu-historico&destino=barco-baia&saida=14:00',
    );
    expect(resposta.status).toBe(200);
    expect(corpo as Mobilidade).toEqual({
      fonte: 'mobilidade',
      simulado: true,
      atualizadoEm: '2026-12-12T12:00:00-03:00',
      fuso: 'America/Sao_Paulo',
      origem: { id: 'museu-historico', nome: 'Museu Histórico', tipo: 'museu' },
      destino: { id: 'barco-baia', nome: 'Passeio de barco pela baía', tipo: 'barco' },
      saida: '14:00',
      pico: false,
      trajetos: [
        { meio: 'carro', duracaoMinutos: 45, chegada: '14:45', chegadaNoDiaSeguinte: false },
        { meio: 'onibus', duracaoMinutos: 68, chegada: '15:08', chegadaNoDiaSeguinte: false },
      ],
    });
  });

  it('aplica o pico e aceita ponto de partida', async () => {
    const { corpo } = await getMobilidade(
      'origem=centro&destino=barco-baia&saida=17:30&meio=carro',
    );
    expect(corpo).toMatchObject({
      pico: true,
      origem: { tipo: 'ponto-de-partida' },
      trajetos: [{ meio: 'carro', duracaoMinutos: 68, chegada: '18:38' }],
    });
  });

  it('não expõe a zona dos lugares', async () => {
    const { corpo } = await getMobilidade('origem=centro&destino=museu-arte&saida=10:00');
    expect(JSON.stringify(corpo)).not.toMatch(/"zona"\s*:/);
  });

  it('responde 404 quando o meio pedido não serve para o par', async () => {
    expect(
      await getErro('origem=museu-historico&destino=barco-baia&saida=14:00&meio=a-pe'),
    ).toEqual({
      status: 404,
      codigo: 'meio_indisponivel',
      mensagem: 'Não há trajeto a pé de Museu Histórico até Passeio de barco pela baía.',
    });
  });

  it.each([
    [
      'origem=lua&destino=centro&saida=10:00',
      'Lugar inexistente: lua. Veja os lugares no catálogo.',
    ],
    [
      'origem=centro&destino=marte&saida=10:00',
      'Lugar inexistente: marte. Veja os lugares no catálogo.',
    ],
    [
      'origem=lua&destino=marte&saida=10:00',
      'Lugar inexistente: lua, marte. Veja os lugares no catálogo.',
    ],
  ])('responde 404 para lugar inexistente: %s', async (query, mensagem) => {
    expect(await getErro(query)).toEqual({ status: 404, codigo: 'lugar_inexistente', mensagem });
  });

  it.each([
    ['', 'origem é obrigatória. destino é obrigatório. saida deve ser um horário HH:MM.'],
    ['origem=centro&destino=aeroporto&saida=25:00', 'saida deve ser um horário HH:MM.'],
    [
      'origem=centro&destino=aeroporto&saida=10:00&meio=barco',
      'meio deve ser um de: carro, onibus, a-pe.',
    ],
    ['origem=centro&destino=aeroporto&saida=10:00&saida=11:00', 'Parâmetro repetido: saida.'],
    ['origem=centro&destino=aeroporto&saida=10:00&tipo=mergulho', 'Parâmetro desconhecido: tipo.'],
    ['origem=centro&destino=centro&saida=10:00', 'origem e destino devem ser diferentes.'],
    [`origem=${'a'.repeat(65)}&destino=centro&saida=10:00`, 'origem deve ser o id de um lugar.'],
    ['origem=Centro&destino=centro&saida=10:00', 'origem deve ser o id de um lugar.'],
    ['origem=centro&destino=&saida=10:00', 'destino deve ser o id de um lugar.'],
  ])('recusa %j com 400 parametros_invalidos', async (query, mensagem) => {
    expect(await getErro(query)).toEqual({ status: 400, codigo: 'parametros_invalidos', mensagem });
  });
});
