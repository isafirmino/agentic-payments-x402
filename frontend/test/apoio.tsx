import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import type { ResultadoDaConfig } from '../src/config.js';

export const URL_DA_API = 'http://127.0.0.1:3002';
export const URL_DO_COGNITO = 'https://cognito-idp.us-east-1.amazonaws.com';
export const AGORA = new Date('2026-12-15T12:00:00.000Z');

export const CONFIG_OK: ResultadoDaConfig = {
  ok: true,
  config: { apiUrl: URL_DA_API, urlDoCognito: URL_DO_COGNITO, clientId: 'cliente12345678' },
};

export const LOGIN_OK = {
  AuthenticationResult: {
    AccessToken: 'token-em-memoria',
    TokenType: 'Bearer',
    RefreshToken: 'descartado',
  },
};

export function createJsonResponse(corpo: unknown, status: number): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function fillLogin(): Promise<void> {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Acessar minha viagem' }));
  await user.type(screen.getByLabelText('E-mail'), 'convidado@exemplo.com');
  await user.type(screen.getByLabelText('Senha'), 'senha-de-teste');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
}

export async function renderLogado(enviar: FetchHttp): Promise<void> {
  const enviarComLogin: FetchHttp = (url, opcoes) => {
    if (url.startsWith(URL_DO_COGNITO)) {
      return Promise.resolve(createJsonResponse(LOGIN_OK, 200));
    }
    if (url === `${URL_DA_API}/passageiro`) {
      return Promise.resolve(createJsonResponse({ saldoCentavos: 100_000, reservas: [] }, 200));
    }
    return enviar(url, opcoes);
  };
  render(<App config={CONFIG_OK} enviar={enviarComLogin} agora={AGORA} />);
  await fillLogin();
  expect(await screen.findByText('R$ 1.000,00')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Fale com nosso agente!' }));
  expect(screen.getByRole('heading', { name: 'Agente Astra' })).toBeInTheDocument();
}
