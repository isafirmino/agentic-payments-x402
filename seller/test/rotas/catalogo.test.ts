import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config, createFacilitadorFalso } from '../apoio.js';
import { LUGARES } from '../../src/dados/lugares.js';
import type { Catalogo } from '../../src/rotas/catalogo.js';

async function getCatalogo(agora: Date) {
  const app = createApp({
    config,
    facilitador: createFacilitadorFalso(),
    escreverLog: () => undefined,
    agora: () => agora,
  });
  const resposta = await app.request('/catalogo');
  return { resposta, catalogo: (await resposta.json()) as Catalogo };
}

function getOferta(catalogo: Catalogo, id: string) {
  const oferta = catalogo.ofertas.find((candidata) => candidata.id === id);
  if (oferta === undefined) {
    throw new Error(`oferta ${id} ausente`);
  }
  return oferta;
}

describe('GET /catalogo', () => {
  const sabadoAsMeioDia = new Date('2026-12-12T15:00:00Z');

  it('responde sem pagamento e sem cabeçalho x402', async () => {
    const { resposta, catalogo } = await getCatalogo(sabadoAsMeioDia);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('PAYMENT-REQUIRED')).toBeNull();
    expect(catalogo).toMatchObject({ simulado: true, fuso: 'America/Sao_Paulo' });
  });

  it('usa o relógio real quando nenhum é injetado', async () => {
    const app = createApp({
      config,
      facilitador: createFacilitadorFalso(),
      escreverLog: () => undefined,
    });
    const resposta = await app.request('/catalogo');
    expect(resposta.status).toBe(200);
    const catalogo = (await resposta.json()) as Catalogo;
    expect(getOferta(catalogo, 'agenda').cobertura.datas?.de).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('não expõe destinatário, configuração nem vagas', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    const texto = JSON.stringify(catalogo);
    expect(texto).not.toContain(config.payTo);
    expect(texto).not.toContain(config.facilitatorUrl);
    expect(texto).not.toMatch(/"vagas"\s*:/);
  });

  it('lista as três ofertas com preço, atualização, rede e ativo', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    expect(
      catalogo.ofertas.map((oferta) => [oferta.rota, oferta.preco, oferta.atualizacao]),
    ).toEqual([
      ['/agenda/cotacoes', { usdc: '0.01', unidades: 10_000 }, 'diária, às 6h'],
      ['/bilheteria/cotacoes', { usdc: '0.03', unidades: 30_000 }, 'tempo real'],
      ['/mobilidade/tempo-de-trajeto', { usdc: '0.02', unidades: 20_000 }, 'tempo real'],
    ]);
    for (const oferta of catalogo.ofertas) {
      expect(oferta.rede).toBe('eip155:84532');
      expect(oferta.ativo).toEqual({
        simbolo: 'USDC',
        endereco: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
        casasDecimais: 6,
        nomeEip712: 'USDC',
        versaoEip712: '2',
      });
      expect(oferta.parametros.type).toBe('object');
    }
  });

  it('declara a cobertura de datas de cada oferta a partir de hoje', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    expect(getOferta(catalogo, 'agenda').cobertura.datas).toEqual({
      de: '2026-12-12',
      ate: '2026-12-25',
    });
    expect(getOferta(catalogo, 'bilheteria').cobertura.datas).toEqual({
      de: '2026-12-12',
      ate: '2026-12-12',
    });
    expect(getOferta(catalogo, 'mobilidade').cobertura.datas).toBeNull();
  });

  it('vira o dia na meia-noite de Florianópolis, não na de UTC', async () => {
    const antes = await getCatalogo(new Date('2026-12-13T02:59:59Z'));
    expect(getOferta(antes.catalogo, 'bilheteria').cobertura.datas).toEqual({
      de: '2026-12-12',
      ate: '2026-12-12',
    });
    const depois = await getCatalogo(new Date('2026-12-13T03:00:00Z'));
    expect(getOferta(depois.catalogo, 'bilheteria').cobertura.datas).toEqual({
      de: '2026-12-13',
      ate: '2026-12-13',
    });
    expect(getOferta(depois.catalogo, 'agenda').cobertura.datas).toEqual({
      de: '2026-12-13',
      ate: '2026-12-26',
    });
  });

  it('declara os tipos cobertos e o tipo não coberto', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    const agenda = getOferta(catalogo, 'agenda');
    expect(agenda.cobertura.tipos).toEqual([
      'barco',
      'museu',
      'trilha',
      'city-tour',
      'oficina-gastronomica',
    ]);
    expect(agenda.cobertura.tiposNaoCobertos).toEqual(['mergulho']);
    expect(getOferta(catalogo, 'mobilidade').cobertura.tipos).toContain('ponto-de-partida');
  });

  it('publica os parâmetros como JSON Schema gerado do mesmo schema da validação', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    const mobilidade = getOferta(catalogo, 'mobilidade').parametros;
    expect(mobilidade).toMatchObject({
      type: 'object',
      required: ['origem', 'destino', 'saida'],
      additionalProperties: false,
    });
    expect(Object.keys(mobilidade.properties ?? {})).toEqual([
      'origem',
      'destino',
      'saida',
      'meio',
    ]);
    const agenda = getOferta(catalogo, 'agenda').parametros;
    expect(Object.keys(agenda.properties ?? {})).toEqual(['data', 'de', 'ate', 'tipo']);
    expect(agenda.oneOf).toHaveLength(2);
    expect(getOferta(catalogo, 'bilheteria').parametros.not).toEqual({
      required: ['atracao', 'tipo'],
    });
  });

  it('lista os lugares só com id, nome e tipo', async () => {
    const { catalogo } = await getCatalogo(sabadoAsMeioDia);
    expect(catalogo.lugares).toHaveLength(LUGARES.length);
    expect(catalogo.lugares).toContainEqual({
      id: 'museu-historico',
      nome: 'Museu Histórico',
      tipo: 'museu',
    });
    expect(catalogo.lugares).toContainEqual({
      id: 'aeroporto',
      nome: 'Aeroporto',
      tipo: 'ponto-de-partida',
    });
    for (const lugar of catalogo.lugares) {
      expect(Object.keys(lugar).sort()).toEqual(['id', 'nome', 'tipo']);
    }
  });
});

describe('retrato do catálogo usado pelo agente', () => {
  it('é igual ao catálogo servido no mesmo instante', async () => {
    const retrato: unknown = JSON.parse(
      readFileSync(new URL('../../../contrato/catalogo.json', import.meta.url), 'utf8'),
    );
    const { catalogo } = await getCatalogo(new Date('2026-12-14T15:00:00Z'));
    expect(catalogo).toEqual(retrato);
  });
});
