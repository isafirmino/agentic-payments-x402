import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/config.js';

const AMBIENTE_VALIDO = {
  VITE_API_URL: 'http://127.0.0.1:3002/',
  VITE_COGNITO_URL_DE_LOGIN: 'https://exemplo.auth.us-east-1.amazoncognito.com/',
  VITE_COGNITO_CLIENT_ID: 'cliente12345678',
};

describe('readConfig', () => {
  it('aceita configuração local válida e remove barra final', () => {
    const resultado = readConfig(AMBIENTE_VALIDO);
    expect(resultado).toEqual({
      ok: true,
      config: {
        apiUrl: 'http://127.0.0.1:3002',
        urlDoCognito: 'https://cognito-idp.us-east-1.amazonaws.com',
        clientId: 'cliente12345678',
      },
    });
  });

  it('aceita API em https e localhost', () => {
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'https://api.exemplo.com' }).ok).toBe(
      true,
    );
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'http://localhost:3002' }).ok).toBe(true);
  });

  it('recusa variáveis ausentes ou vazias', () => {
    const resultado = readConfig({ VITE_API_URL: 'http://127.0.0.1:3002' });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) {
      expect(resultado.erro).toContain('Configuração incompleta');
    }
  });

  it('recusa API em http fora de localhost ou com query/credenciais', () => {
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'http://api.exemplo.com' }).ok).toBe(
      false,
    );
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'nao-e-url' }).ok).toBe(false);
    expect(
      readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'https://user:pass@api.exemplo.com' }).ok,
    ).toBe(false);
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_API_URL: 'http://127.0.0.1:3002?x=1' }).ok).toBe(
      false,
    );
  });

  it.each([
    'http://exemplo.auth.us-east-1.amazoncognito.com',
    'https://exemplo.auth.us-east-1.amazoncognito.com.site.com',
    'https://exemplo.auth.us-east-1.evil/x.amazoncognito.com',
    'https://login.exemplo.com',
  ])('não manda a senha para fora da AWS: %s', (url) => {
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_COGNITO_URL_DE_LOGIN: url }).ok).toBe(false);
  });

  it('exige https na URL do Cognito e valida o clientId', () => {
    expect(
      readConfig({
        ...AMBIENTE_VALIDO,
        VITE_COGNITO_URL_DE_LOGIN: 'http://localhost:9000',
      }).ok,
    ).toBe(false);
    expect(readConfig({ ...AMBIENTE_VALIDO, VITE_COGNITO_CLIENT_ID: 'curto' }).ok).toBe(false);
  });
});
