import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { AGORA, CONFIG_OK, URL_DA_API, createJsonResponse, renderLogado } from './apoio.js';

const TAREFA = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const OFERTA = {
  id: '1c9d4d5e-3b7d-4bad-9bdd-2b0d7b3dcb6d',
  atracao: 'barco-baia',
  nome: 'Passeio de barco pela baía',
  data: '2026-12-15',
  horario: '16:00',
  pessoas: 4,
  vagas: 8,
  precoPorPessoaCentavos: 13_200,
  totalCentavos: 52_800,
};
const RESERVA = {
  ...OFERTA,
  codigo: 'AST-1C9D4D',
  estado: 'confirmada',
  criadaEm: '2026-12-15T12:00:00.000Z',
};
const RESUMO = {
  tarefaId: TAREFA,
  teto: '50000',
  disponivel: '50000',
  reservado: '0',
  gastoConfirmado: '0',
  compras: [],
  avisos: [],
};

async function askPasseio(oferta: object, ...respostas: (Response | Error)[]) {
  const enviar = vi
    .fn<FetchHttp>()
    .mockResolvedValueOnce(createJsonResponse(RESUMO, 201))
    .mockResolvedValueOnce(
      createJsonResponse({ resposta: 'Recomendo o barco.', resumo: RESUMO, oferta }, 200),
    );
  respostas.forEach((resposta) =>
    resposta instanceof Error
      ? enviar.mockRejectedValueOnce(resposta)
      : enviar.mockResolvedValueOnce(resposta),
  );
  await renderLogado(enviar);
  await userEvent.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
  await userEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
  const cartao = await screen.findByRole('region', { name: /Passeio indicado/ });
  return { enviar, cartao };
}

describe('reserva pelo cartão do chat', () => {
  it('só desconta do saldo depois do toque em Reservar, e cancelar devolve', async () => {
    const { enviar, cartao } = await askPasseio(
      OFERTA,
      createJsonResponse({ saldoCentavos: 47_200, reservas: [RESERVA] }, 201),
      createJsonResponse(
        { saldoCentavos: 100_000, reservas: [{ ...RESERVA, estado: 'cancelada' }] },
        200,
      ),
    );
    expect(cartao).toHaveTextContent(/15\/12\/2026 às 16:00 · 4 pessoas.*R\$ 528,00/);
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(screen.getByText('R$ 1.000,00')).toBeInTheDocument();

    await userEvent.click(within(cartao).getByRole('button', { name: 'Reservar' }));
    expect(await screen.findByText('R$ 472,00')).toBeInTheDocument();
    expect(enviar.mock.calls[2]?.[0]).toBe(`${URL_DA_API}/tarefas/${TAREFA}/reservas`);
    expect(enviar.mock.calls[2]?.[1].body).toBe(JSON.stringify({ ofertaId: OFERTA.id }));
    expect(cartao).toHaveTextContent('Reserva confirmada · AST-1C9D4D');
    expect(within(cartao).queryByRole('button')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar reserva AST-1C9D4D' }));
    expect(await screen.findByText('R$ 1.000,00')).toBeInTheDocument();
    expect(cartao).toHaveTextContent('O valor voltou ao saldo');
  });

  it('não oferece reserva acima do saldo', async () => {
    const { cartao } = await askPasseio({ ...OFERTA, totalCentavos: 100_001 });
    expect(cartao).toHaveTextContent('Seu saldo não cobre este passeio.');
    expect(within(cartao).queryByRole('button')).not.toBeInTheDocument();
  });

  it('mostra a recusa da API e, sem resposta, explica que repetir não cobra de novo', async () => {
    const erro = { tipo: 'reserva', motivo: 'ja_reservado', mensagem: 'Você já tem reserva.' };
    const { cartao } = await askPasseio(
      OFERTA,
      new Error('sem rede'),
      createJsonResponse({ erro }, 409),
    );
    await userEvent.click(within(cartao).getByRole('button', { name: 'Reservar' }));
    expect(await within(cartao).findByRole('alert')).toHaveTextContent(
      /nunca é cobrada duas vezes/,
    );
    await userEvent.click(within(cartao).getByRole('button', { name: 'Reservar' }));
    await waitFor(() => {
      expect(within(cartao).getByRole('alert')).toHaveTextContent('Você já tem reserva.');
    });
    expect(screen.getByText('R$ 1.000,00')).toBeInTheDocument();
  });

  it('pede novo login se a sessão venceu na hora de reservar', async () => {
    const erro = { tipo: 'nao_autenticado', motivo: 'token', mensagem: 'x' };
    const { cartao } = await askPasseio(OFERTA, createJsonResponse({ erro }, 401));
    await userEvent.click(within(cartao).getByRole('button', { name: 'Reservar' }));
    expect(await screen.findByText(/Sua sessão expirou/)).toBeInTheDocument();
  });
});

describe('página inicial', () => {
  function renderInicio() {
    const enviar = vi.fn<FetchHttp>();
    render(<App config={CONFIG_OK} enviar={enviar} agora={AGORA} />);
    return enviar;
  }

  it('busca voos simulados e confere cidades e datas', async () => {
    const user = userEvent.setup();
    const enviar = renderInicio();
    await user.click(screen.getByRole('button', { name: 'Buscar voos' }));
    expect(screen.getByText('Ida · São Paulo → Florianópolis · 22/12/2026')).toBeInTheDocument();
    expect(screen.getByText('Volta · Florianópolis → São Paulo · 29/12/2026')).toBeInTheDocument();
    expect(screen.getAllByText(/· direto$/)).toHaveLength(6);

    await user.selectOptions(screen.getByLabelText('Destino'), 'GRU');
    expect(screen.queryByText(/^Ida ·/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Buscar voos' }));
    expect(screen.getByText('Escolha uma origem e um destino diferentes.')).toBeInTheDocument();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('guarda o pedido feito antes do login e leva ao cartão de acesso', async () => {
    const user = userEvent.setup();
    const enviar = renderInicio();
    await user.click(screen.getByRole('button', { name: 'Passeios' }));
    await user.selectOptions(screen.getByLabelText('Pessoas'), '4');
    await user.click(screen.getByRole('button', { name: 'Ver com o agente' }));
    expect(screen.getByText(/Seu pedido fica guardado: “Somos 4 pessoas\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Entrar para conversar' }));
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('mostra hotéis e carros como exemplos', async () => {
    renderInicio();
    await userEvent.click(screen.getByRole('button', { name: 'Hotéis' }));
    expect(screen.getByText('Pousada da Enseada')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Carros' }));
    expect(screen.getByText(/Aqui só os passeios são reservados/)).toBeInTheDocument();
  });
});
