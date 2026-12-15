import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { saveEstadoPendente } from '../src/autenticacao/pkce.js';
import type { ArmazenamentoDeSessao } from '../src/autenticacao/pkce.js';
import type { ResultadoDaConfig } from '../src/config.js';

const CONFIG_OK: ResultadoDaConfig = {
  ok: true,
  config: {
    apiUrl: 'http://127.0.0.1:3002',
    urlDeLogin: 'https://exemplo.auth.us-east-1.amazoncognito.com',
    clientId: 'cliente12345678',
  },
};

function createArmazenamento(): ArmazenamentoDeSessao & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
    removeItem: (chave) => {
      dados.delete(chave);
    },
  };
}

describe('Login obrigatório com Cognito', () => {
  it('exibe a tela da Astra sem chamar a API antes do login', () => {
    const enviar = vi.fn<FetchHttp>();
    render(
      <App
        config={CONFIG_OK}
        enviar={enviar}
        armazenamento={createArmazenamento()}
        localizacao={{ origin: 'http://localhost:5173', pathname: '/', search: '' }}
      />,
    );

    expect(screen.getByText('Astra Companhia Aérea')).toBeInTheDocument();
    expect(screen.getByText('Da chegada ao último passeio.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar com conta convidada' })).toBeEnabled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('salva PKCE em sessionStorage e redireciona para o Cognito ao clicar em entrar', async () => {
    const user = userEvent.setup();
    const armazenamento = createArmazenamento();
    const redirecionar = vi.fn();

    render(
      <App
        config={CONFIG_OK}
        enviar={vi.fn<FetchHttp>()}
        armazenamento={armazenamento}
        redirecionar={redirecionar}
        localizacao={{ origin: 'http://localhost:5173', pathname: '/', search: '' }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Entrar com conta convidada' }));

    await waitFor(() => {
      expect(redirecionar).toHaveBeenCalledTimes(1);
    });
    const destino = new URL(String(redirecionar.mock.calls[0]?.[0]));
    expect(destino.origin).toBe('https://exemplo.auth.us-east-1.amazoncognito.com');
    expect(destino.pathname).toBe('/oauth2/authorize');
    expect(destino.searchParams.get('code_challenge_method')).toBe('S256');
    expect(destino.searchParams.get('redirect_uri')).toBe('http://localhost:5173/entrar');
    expect(armazenamento.dados.size).toBe(1);
  });

  it('conclui o login em /entrar mantendo o token só em memória e sai pelo /logout', async () => {
    const user = userEvent.setup();
    const armazenamento = createArmazenamento();
    const estado = { verificador: 'v'.repeat(43), state: 's'.repeat(43) };
    saveEstadoPendente(armazenamento, estado);

    const enviar = vi.fn<FetchHttp>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'token-em-memoria',
          token_type: 'Bearer',
          refresh_token: 'descartado',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const redirecionar = vi.fn();
    const limparEndereco = vi.fn();

    render(
      <StrictMode>
        <App
          config={CONFIG_OK}
          enviar={enviar}
          armazenamento={armazenamento}
          redirecionar={redirecionar}
          limparEndereco={limparEndereco}
          localizacao={{
            origin: 'http://localhost:5173',
            pathname: '/entrar',
            search: `?code=codigo-ok&state=${estado.state}`,
          }}
        />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
    });

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(limparEndereco).toHaveBeenCalledTimes(1);
    expect(armazenamento.dados.size).toBe(0);
    expect(window.localStorage.length).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Sair' }));
    expect(redirecionar).toHaveBeenCalledWith(
      'https://exemplo.auth.us-east-1.amazoncognito.com/logout?client_id=cliente12345678&logout_uri=http%3A%2F%2Flocalhost%3A5173%2F',
    );
  });

  it('desabilita o botão e exibe erro quando a configuração está ausente', () => {
    render(
      <App
        config={{ ok: false, erro: 'Configuração incompleta.' }}
        enviar={vi.fn<FetchHttp>()}
        armazenamento={createArmazenamento()}
        localizacao={{ origin: 'http://localhost:5173', pathname: '/', search: '' }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Configuração incompleta.');
    expect(screen.getByRole('button', { name: 'Entrar com conta convidada' })).toBeDisabled();
  });

  it('exibe erro em português quando o retorno em /entrar falha', async () => {
    const armazenamento = createArmazenamento();
    render(
      <App
        config={CONFIG_OK}
        enviar={vi.fn<FetchHttp>()}
        armazenamento={armazenamento}
        limparEndereco={vi.fn()}
        localizacao={{
          origin: 'http://localhost:5173',
          pathname: '/entrar',
          search: '?code=x&state=invalido',
        }}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/confirmação de segurança do login expirou/i)).toBeInTheDocument();
    });
  });
});
