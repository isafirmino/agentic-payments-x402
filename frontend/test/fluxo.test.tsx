import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { saveEstadoPendente } from '../src/autenticacao/pkce.js';
import type { ArmazenamentoDeSessao } from '../src/autenticacao/pkce.js';
import type { ResultadoDaConfig } from '../src/config.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const HASH_BILHETERIA = `0x${'11'.repeat(32)}`;
const HASH_MOBILIDADE = `0x${'22'.repeat(32)}`;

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

async function renderLogado(enviar: FetchHttp) {
  const armazenamento = createArmazenamento();
  const estado = { verificador: 'v'.repeat(43), state: 's'.repeat(43) };
  saveEstadoPendente(armazenamento, estado);

  render(
    <App
      config={CONFIG_OK}
      enviar={enviar}
      armazenamento={armazenamento}
      limparEndereco={vi.fn()}
      redirecionar={vi.fn()}
      agora={new Date('2026-12-15T12:00:00.000Z')}
      localizacao={{
        origin: 'http://localhost:5173',
        pathname: '/entrar',
        search: `?code=codigo-ok&state=${estado.state}`,
      }}
    />,
  );

  await userEvent.click(await screen.findByRole('button', { name: /Fale com nosso agente/i }));
  expect(screen.getByText('Assistente de Passeios em Florianópolis')).toBeInTheDocument();
}

describe('Fluxo principal completo do frontend', () => {
  it('conclui cenário de compra útil exibindo resposta segura, compras e links da Base Sepolia', async () => {
    const user = userEvent.setup();
    const resumoInicial = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '50000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };
    const resumoFinal = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '0',
      reservado: '0',
      gastoConfirmado: '50000',
      compras: [
        {
          reservaId: 'r1',
          rota: 'bilheteria',
          valor: '30000',
          estado: 'confirmada',
          hash: HASH_BILHETERIA,
        },
        {
          reservaId: 'r2',
          rota: 'mobilidade',
          valor: '20000',
          estado: 'confirmada',
          hash: HASH_MOBILIDADE,
        },
      ],
      avisos: [],
    };

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoInicial, 201))
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            resposta:
              'Recomendação: sessão das **16:00**.\n\n- **Barco pela baía**: 8 vagas\n- <script>alert(1)</script>',
            resumo: resumoFinal,
          },
          200,
        ),
      );

    await renderLogado(enviar);

    await user.click(screen.getByRole('button', { name: /Passeio hoje com horário apertado/i }));
    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Bilheteria (tempo real)')).toBeInTheDocument();
    });

    expect(screen.getByText('16:00').tagName).toBe('STRONG');
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('Mobilidade (trajeto)')).toBeInTheDocument();

    const links = screen.getAllByRole('link', { name: /Ver na Base Sepolia/i });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', `https://sepolia.basescan.org/tx/${HASH_BILHETERIA}`);
    expect(links[1]).toHaveAttribute('href', `https://sepolia.basescan.org/tx/${HASH_MOBILIDADE}`);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('trata 502 sem resumo consultando GET /tarefas/{id} e trata 401 no botão Atualizar resumo', async () => {
    const user = userEvent.setup();
    const resumoInicial = {
      tarefaId: TAREFA_ID,
      teto: '30000',
      disponivel: '30000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };
    const resumoComCompra = {
      tarefaId: TAREFA_ID,
      teto: '30000',
      disponivel: '0',
      reservado: '0',
      gastoConfirmado: '30000',
      compras: [
        {
          reservaId: 'r1',
          rota: 'bilheteria',
          valor: '30000',
          estado: 'confirmada',
          hash: HASH_BILHETERIA,
        },
      ],
      avisos: ['Resumo sem conferência na blockchain agora.'],
    };

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoInicial, 201))
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            erro: {
              tipo: 'agente',
              motivo: 'prazo',
              mensagem: 'O agente demorou demais para responder.',
            },
            resumo: null,
          },
          502,
        ),
      )
      .mockResolvedValueOnce(createJsonResponse(resumoComCompra, 200))
      .mockResolvedValueOnce(
        createJsonResponse(
          { erro: { tipo: 'nao_autenticado', motivo: 'token', mensagem: 'Vencido.' } },
          401,
        ),
      );

    await renderLogado(enviar);

    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    const campoTeto = screen.getByLabelText(/Teto de gasto da tarefa/i);
    await user.clear(campoTeto);
    await user.type(campoTeto, '0,03');

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Bilheteria (tempo real)')).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/demorou demais/i);

    await user.click(screen.getByRole('button', { name: 'Atualizar resumo' }));
    await waitFor(() => {
      expect(screen.getByText(/Sua sessão expirou/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Bilheteria (tempo real)')).toBeInTheDocument();
  });

  it('permite conversa com teto zero mantendo compras vazias e gasto zero', async () => {
    const user = userEvent.setup();
    const resumoZero = {
      tarefaId: TAREFA_ID,
      teto: '0',
      disponivel: '0',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoZero, 201))
      .mockResolvedValueOnce(
        createJsonResponse(
          { resposta: 'Cobrimos dois passeios de barco.', resumo: resumoZero },
          200,
        ),
      );

    await renderLogado(enviar);

    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    const campoTeto = screen.getByLabelText(/Teto de gasto da tarefa/i);
    await user.clear(campoTeto);
    await user.type(campoTeto, '0');

    await user.click(screen.getByRole('button', { name: /Conhecer os passeios de barco/i }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Cobrimos dois passeios de barco.')).toBeInTheDocument();
    });
    expect(screen.getByText(/Nenhuma compra paga registrada/i)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });

  it('reconsulta o resumo quando 200 retorna resumo nulo e avisa se a reconsulta falhar', async () => {
    const user = userEvent.setup();
    const resumoInicial = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '50000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoInicial, 201))
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Resposta sem resumo.', resumo: null }, 200),
      )
      .mockRejectedValueOnce(new Error('sem rede'));

    await renderLogado(enviar);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Resposta sem resumo.')).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/conexão com a API falhou/i);
  });

  it('descarta atualização atrasada de resumo se o usuário abrir Nova conversa', async () => {
    const user = userEvent.setup();
    const resumoT1 = {
      tarefaId: TAREFA_ID,
      teto: '30000',
      disponivel: '30000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };
    const controle: { resolver: ((resposta: Response) => void) | null } = { resolver: null };
    const getAtrasado = new Promise<Response>((resolve) => {
      controle.resolver = resolve;
    });

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoT1, 201))
      .mockResolvedValueOnce(createJsonResponse({ resposta: 'Ok.', resumo: resumoT1 }, 200))
      .mockImplementationOnce(() => getAtrasado);

    await renderLogado(enviar);

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Atualizar resumo' })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: 'Atualizar resumo' }));
    await user.click(screen.getByRole('button', { name: 'Nova conversa' }));

    controle.resolver?.(createJsonResponse(resumoT1, 200));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Opções avançadas/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Teto desta tarefa:/i)).not.toBeInTheDocument();
  });

  const RESUMO_VAZIO = {
    tarefaId: TAREFA_ID,
    teto: '50000',
    disponivel: '50000',
    reservado: '0',
    gastoConfirmado: '0',
    compras: [],
    avisos: [],
  };
  const ETAPA = { id: 1, acao: 'bilheteria', consulta: { tipo: 'barco' }, situacao: 'iniciada' };

  function createFluxoAberto() {
    const controle: { atual: ReadableStreamDefaultController<Uint8Array> | null } = { atual: null };
    const resposta = new Response(
      new ReadableStream<Uint8Array>({
        start(aberto) {
          controle.atual = aberto;
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );
    return {
      resposta,
      sendEvento: (evento: unknown) => {
        controle.atual?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(evento)}\n\n`));
      },
      close: () => {
        controle.atual?.close();
      },
    };
  }

  it('mostra a etapa durante a resposta e, se o fluxo for cortado, avisa sem reenviar', async () => {
    const user = userEvent.setup();
    const fluxo = createFluxoAberto();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(RESUMO_VAZIO, 201))
      .mockResolvedValueOnce(fluxo.resposta)
      .mockResolvedValueOnce(createJsonResponse(RESUMO_VAZIO, 200));
    await renderLogado(enviar);
    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    fluxo.sendEvento({ etapa: ETAPA });
    expect(await screen.findByText('Vendo as vagas e os preços de hoje...')).toBeInTheDocument();
    expect(screen.queryByText(/USDC$|Comprando|Comprou/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    expect(screen.getByText(/^Comprando da Bilheteria/)).toBeInTheDocument();
    expect(screen.getByText(/atualizados no fim da resposta/)).toBeInTheDocument();
    fluxo.close();

    expect(await screen.findByText(/pagamento ainda sem confirmação/)).toBeInTheDocument();
    expect(screen.getByText('Resposta interrompida antes do fim.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/pode ainda estar terminando a consulta/);
    await waitFor(() => {
      expect(enviar).toHaveBeenCalledTimes(4);
    });
    expect(enviar.mock.calls[3]?.[1].method).toBe('GET');
  });

  it('ignora o que chega depois de sair no meio da resposta', async () => {
    const user = userEvent.setup();
    const fluxo = createFluxoAberto();
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(RESUMO_VAZIO, 201))
      .mockResolvedValueOnce(fluxo.resposta);
    await renderLogado(enviar);
    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    fluxo.sendEvento({ etapa: ETAPA });
    await screen.findByText('Vendo as vagas e os preços de hoje...');

    await user.click(screen.getByRole('button', { name: 'Sair' }));
    fluxo.sendEvento({ texto: 'Atrasado' });
    fluxo.close();
    expect(
      await screen.findByRole('button', { name: 'Entrar com conta convidada' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Atrasado')).not.toBeInTheDocument();
    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it('não envia a pergunta se a pessoa sair enquanto a tarefa é criada', async () => {
    const user = userEvent.setup();
    let responder: (resposta: Response) => void = () => undefined;
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            responder = resolve;
          }),
      );
    await renderLogado(enviar);
    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await user.click(screen.getByRole('button', { name: 'Sair' }));
    responder(createJsonResponse(RESUMO_VAZIO, 201));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it('avisa quando a resposta termina sem texto e não fala de compra na falha', async () => {
    const user = userEvent.setup();
    const fluxo = createFluxoAberto();
    const erro = {
      tipo: 'agente',
      motivo: 'falha_no_turno',
      mensagem: 'O agente não conseguiu concluir a resposta. Confira no resumo se houve compra.',
    };
    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(RESUMO_VAZIO, 201))
      .mockResolvedValueOnce(fluxo.resposta)
      .mockResolvedValueOnce(createJsonResponse({ erro, resumo: RESUMO_VAZIO }, 502));
    await renderLogado(enviar);
    const campo = screen.getByLabelText('Descreva seu pedido de roteiro');
    await user.type(campo, 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    fluxo.sendEvento({ texto: 'Vou comprar.' });
    fluxo.sendEvento({ etapa: ETAPA });
    fluxo.sendEvento({ fim: { erro: null, resumo: RESUMO_VAZIO } });
    fluxo.close();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Pergunte de novo/);
    expect(screen.queryByText('Vou comprar.')).not.toBeInTheDocument();

    await user.type(campo, 'De novo?');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /^O agente não conseguiu concluir a resposta\.$/,
      );
    });
  });
});
