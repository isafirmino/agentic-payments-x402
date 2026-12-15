import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const BASE = { COGNITO_USER_POOL_ID: 'us-east-1_Exemplo12', COGNITO_CLIENT_ID: 'cliente1exemplo' };
const ERRO_ORIGEM =
  'ORIGEM_DO_FRONTEND precisa ser uma origem https, ou http só para localhost, sem caminho, usuário, senha, query ou fragmento.';

describe('loadConfig', () => {
  it('aceita a configuração mínima, sem origem liberada', () => {
    const esperado = {
      ok: true,
      config: {
        userPoolId: 'us-east-1_Exemplo12',
        clientId: 'cliente1exemplo',
        porta: 3002,
        agenteUrl: 'http://127.0.0.1:8080',
      },
    };
    expect(loadConfig(BASE)).toEqual(esperado);
    expect(loadConfig({ ...BASE, API_PORT: '', AGENTE_URL: '', ORIGEM_DO_FRONTEND: '' })).toEqual(
      esperado,
    );
  });

  it('aceita porta e origem configuradas', () => {
    const resultado = loadConfig({
      ...BASE,
      API_PORT: '3003',
      AGENTE_URL: 'http://localhost:9090/',
      ORIGEM_DO_FRONTEND: 'http://localhost:5173/',
    });
    expect(resultado.ok && resultado.config).toMatchObject({
      porta: 3003,
      agenteUrl: 'http://localhost:9090',
      origemDoFrontend: 'http://localhost:5173',
    });
  });

  it.each([
    'http://agente.exemplo.com',
    'https://a:b@exemplo.com',
    'https://exemplo.com/x',
    'agente',
  ])('recusa AGENTE_URL %s', (url) => {
    const resultado = loadConfig({ ...BASE, AGENTE_URL: url });
    expect(resultado).toMatchObject({
      ok: false,
      erros: [expect.stringContaining('AGENTE_URL precisa ser uma origem https')],
    });
  });

  it.each([['abc'], ['0'], ['70000'], ['3000.5'], ['1e3']])('recusa API_PORT %s', (porta) => {
    expect(loadConfig({ ...BASE, API_PORT: porta })).toEqual({
      ok: false,
      erros: ['API_PORT precisa ser um inteiro entre 1 e 65535.'],
    });
  });

  it.each([
    ['*'],
    ['http://exemplo.com'],
    ['https://exemplo.com/tela'],
    ['https://eu@exemplo.com'],
    ['https://exemplo.com?x=1'],
    ['https://a.com,https://b.com'],
  ])('recusa ORIGEM_DO_FRONTEND %s', (origem) => {
    expect(loadConfig({ ...BASE, ORIGEM_DO_FRONTEND: origem })).toEqual({
      ok: false,
      erros: [ERRO_ORIGEM],
    });
  });

  it.each([['sa-east-1_Exemplo12'], ['Exemplo12'], ['us-east-1_com-hifen']])(
    'recusa COGNITO_USER_POOL_ID %s',
    (id) => {
      expect(loadConfig({ ...BASE, COGNITO_USER_POOL_ID: id })).toEqual({
        ok: false,
        erros: [
          'COGNITO_USER_POOL_ID precisa ser o id de um user pool em us-east-1, como us-east-1_Exemplo12.',
        ],
      });
    },
  );

  it('recusa COGNITO_CLIENT_ID fora do formato', () => {
    expect(loadConfig({ ...BASE, COGNITO_CLIENT_ID: 'com espaço' })).toEqual({
      ok: false,
      erros: ['COGNITO_CLIENT_ID precisa ter só letras e números.'],
    });
  });

  it('reúne os erros das variáveis ausentes ou vazias', () => {
    const erros = ['COGNITO_USER_POOL_ID é obrigatório.', 'COGNITO_CLIENT_ID é obrigatório.'];
    expect(loadConfig({})).toEqual({ ok: false, erros });
    expect(loadConfig({ COGNITO_USER_POOL_ID: '', COGNITO_CLIENT_ID: '' })).toEqual({
      ok: false,
      erros,
    });
  });
});
