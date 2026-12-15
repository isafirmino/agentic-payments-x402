import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { createJsonResponse, renderLogado } from './apoio.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

const RESUMO_INICIAL = {
  tarefaId: TAREFA_ID,
  teto: '50000',
  disponivel: '50000',
  reservado: '0',
  gastoConfirmado: '0',
  compras: [],
  avisos: [],
};

describe('Tela de viagem e chat', () => {
  it('exibe cartão da viagem, preenche sugestão sem enviar e cria tarefa só no 1º envio', async () => {
    const user = userEvent.setup();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse(RESUMO_INICIAL, 201))
      .mockResolvedValueOnce(
        createJsonResponse(
          { resposta: 'Recomendo a sessão das **16:00**.', resumo: RESUMO_INICIAL },
          200,
        ),
      )
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Há **8 vagas**.', resumo: RESUMO_INICIAL }, 200),
      );

    await renderLogado(enviar);

    expect(screen.getByRole('region', { name: 'Viagem em andamento' })).toHaveTextContent(
      /GRU.*São Paulo.*FLN.*Florianópolis.*FLN402/,
    );

    await user.click(screen.getByRole('button', { name: /Passeio hoje com horário apertado/i }));
    const campo = screen.getByLabelText('Descreva seu pedido de roteiro');
    expect(campo).toHaveValue(
      'Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje.',
    );
    expect(enviar).toHaveBeenCalledTimes(0);

    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await waitFor(() => {
      expect(screen.getByText('16:00').tagName).toBe('STRONG');
    });

    await user.type(campo, 'Quantas vagas?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await waitFor(() => {
      expect(screen.getByText('8 vagas').tagName).toBe('STRONG');
    });

    expect(enviar).toHaveBeenCalledTimes(3);
    expect(enviar.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3002/tarefas');
    expect(enviar.mock.calls[1]?.[0]).toBe(`http://127.0.0.1:3002/tarefas/${TAREFA_ID}/mensagens`);
    expect(enviar.mock.calls[2]?.[0]).toBe(`http://127.0.0.1:3002/tarefas/${TAREFA_ID}/mensagens`);

    await user.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(screen.queryByText('16:00')).not.toBeInTheDocument();
  });

  it('preserva o histórico ao receber 401 e oferece novo login', async () => {
    const user = userEvent.setup();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse(RESUMO_INICIAL, 201))
      .mockResolvedValueOnce(
        createJsonResponse(
          { erro: { tipo: 'nao_autenticado', motivo: 'token', mensagem: 'Vencido.' } },
          401,
        ),
      );

    await renderLogado(enviar);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText(/Sua sessão expirou/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Barco hoje?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Entrar novamente' }));
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(screen.queryByText('Barco hoje?')).not.toBeInTheDocument();
  });

  it('não reenvia POST em erro incerto e consulta GET /tarefas/{id} uma vez', async () => {
    const user = userEvent.setup();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse(RESUMO_INICIAL, 201))
      .mockRejectedValueOnce(new Error('queda de rede'))
      .mockResolvedValueOnce(createJsonResponse(RESUMO_INICIAL, 200));

    await renderLogado(enviar);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/conexão com a API falhou/i);
    });
    expect(enviar).toHaveBeenCalledTimes(3);
    expect(enviar.mock.calls[2]?.[0]).toBe(`http://127.0.0.1:3002/tarefas/${TAREFA_ID}`);
    expect(enviar.mock.calls[2]?.[1]?.method).toBe('GET');
  });

  it('não envia mensagem se a criação da tarefa for recusada', async () => {
    const user = userEvent.setup();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(
        createJsonResponse(
          { erro: { tipo: 'pedido_invalido', motivo: 'teto', mensagem: 'Teto recusado.' } },
          400,
        ),
      );

    await renderLogado(enviar);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Teto recusado.');
    });
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});
