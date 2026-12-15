import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppDaConfig } from '../src/montagem.js';
import type * as Token from '../src/token.js';
import { createVerificador } from '../src/token.js';
import { CLIENT_ID, USER_POOL_ID } from './apoio.js';

vi.mock('../src/token.js', async (importar) => ({
  ...(await importar<typeof Token>()),
  createVerificador: vi.fn(() => () => Promise.resolve({ ok: false, motivo: 'ausente' })),
}));

const ORIGEM = 'https://viagens.exemplo.com';
const CONFIG = {
  userPoolId: USER_POOL_ID,
  clientId: CLIENT_ID,
  porta: 3002,
  agenteUrl: 'http://127.0.0.1:8080',
};

describe('createAppDaConfig', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockReturnValue();
  });

  it('confere o token com o user pool e o aplicativo configurados', () => {
    createAppDaConfig(CONFIG);
    expect(createVerificador).toHaveBeenCalledWith({
      userPoolId: USER_POOL_ID,
      clientId: CLIENT_ID,
    });
  });

  it.each([
    ['com origem', { ...CONFIG, origemDoFrontend: ORIGEM }, ORIGEM],
    ['sem origem', CONFIG, null],
  ])('libera o CORS %s configurada', async (_caso, config, esperado) => {
    const resposta = await createAppDaConfig(config).request('/tarefas', {
      headers: { Origin: ORIGEM },
    });
    expect(resposta.status).toBe(401);
    expect(resposta.headers.get('Access-Control-Allow-Origin')).toBe(esperado);
  });
});
