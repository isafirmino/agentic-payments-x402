import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { createJsonResponse, renderLogado } from './apoio.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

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
      .mockResolvedValueOnce(createJsonResponse(resumoCriado, 201))
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Consulta concluída.', resumo: resumoCriado }, 200),
      );

    await renderLogado(enviar);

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
    expect(enviar.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ teto: '0,03' }));
    expect(enviar.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ pergunta: 'Barco hoje?' }));

    await user.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(screen.getByRole('button', { name: /Opções avançadas/i })).toBeInTheDocument();
  });

  it('bloqueia envio quando o teto digitado é inválido sem chamar a API', async () => {
    const user = userEvent.setup();
    const enviar = vi.fn<FetchHttp>();

    await renderLogado(enviar);

    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    const campoTeto = screen.getByLabelText(/Teto de gasto da tarefa/i);
    await user.clear(campoTeto);
    await user.type(campoTeto, '2,00');

    expect(screen.getByRole('alert')).toHaveTextContent(/1,00 USDC/);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    expect(enviar).toHaveBeenCalledTimes(0);
  });
});
