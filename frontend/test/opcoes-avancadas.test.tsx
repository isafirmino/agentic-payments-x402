import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { saveEstadoPendente } from '../src/autenticacao/pkce.js';
import type { ArmazenamentoDeSessao } from '../src/autenticacao/pkce.js';
import type { ResultadoDaConfig } from '../src/config.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

const CONFIG_OK: ResultadoDaConfig = {
  ok: true,
  config: {
    apiUrl: 'http://127.0.0.1:3002',
    urlDeLogin: 'https://exemplo.auth.us-east-1.amazoncognito.com',
    clientId: 'cliente12345678',
  },
};

function createJsonResponse(corpo: unknown, status: number): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createArmazenamento(): ArmazenamentoDeSessao {
  const dados = new Map<string, string>();
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
    removeItem: (chave) => {
      dados.delete(chave);
    },
  };
}

async function renderAutenticado(enviar: FetchHttp) {
  const armazenamento = createArmazenamento();
  const estado = { verificador: 'v'.repeat(43), state: 's'.repeat(43) };
  saveEstadoPendente(armazenamento, estado);

  render(
    <App
      config={CONFIG_OK}
      enviar={enviar}
      armazenamento={armazenamento}
      limparEndereco={vi.fn()}
      localizacao={{
        origin: 'http://localhost:5173',
        pathname: '/entrar',
        search: `?code=codigo-ok&state=${estado.state}`,
      }}
    />,
  );

  await userEvent.click(await screen.findByRole('button', { name: /Fale com nosso agente/i }));
  expect(screen.getByRole('button', { name: /Opções avançadas/i })).toBeInTheDocument();
}

describe('Opções avançadas e teto da tarefa', () => {
  it('inicia recolhida com padrão 0,05, envia teto escolhido em POST /tarefas e trava depois', async () => {
    const user = userEvent.setup();
    const resumoCriado = {
      tarefaId: TAREFA_ID,
      teto: '30000',
      disponivel: '30000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoCriado, 201))
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Consulta concluída.', resumo: resumoCriado }, 200),
      );

    await renderAutenticado(enviar);

    const alternar = screen.getByRole('button', { name: /Opções avançadas/i });
    expect(alternar).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText(/Teto de gasto da tarefa/i)).not.toBeInTheDocument();

    await user.click(alternar);
    const campoTeto = screen.getByLabelText(/Teto de gasto da tarefa/i);
    expect(campoTeto).toHaveValue('0,05');

    await user.clear(campoTeto);
    await user.type(campoTeto, '0');
    expect(screen.getByText(/responde apenas com dados gratuitos/i)).toBeInTheDocument();

    await user.clear(campoTeto);
    await user.type(campoTeto, '0,03');

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText(/Teto desta tarefa:/i)).toHaveTextContent('0,03 USDC');
    });

    expect(screen.queryByLabelText(/Teto de gasto da tarefa/i)).not.toBeInTheDocument();
    expect(enviar.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ teto: '0,03' }));
    expect(enviar.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ pergunta: 'Barco hoje?' }));

    await user.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(screen.getByRole('button', { name: /Opções avançadas/i })).toBeInTheDocument();
  });

  it('bloqueia envio quando o teto digitado é inválido sem chamar a API', async () => {
    const user = userEvent.setup();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(
        createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200),
      );

    await renderAutenticado(enviar);

    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    const campoTeto = screen.getByLabelText(/Teto de gasto da tarefa/i);
    await user.clear(campoTeto);
    await user.type(campoTeto, '2,00');

    expect(screen.getByRole('alert')).toHaveTextContent(/1,00 USDC/);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    expect(enviar).toHaveBeenCalledTimes(1);
  });
});
