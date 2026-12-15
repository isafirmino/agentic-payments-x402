import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import type { Resumo } from '../src/api/cliente.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { saveEstadoPendente } from '../src/autenticacao/pkce.js';
import type { ArmazenamentoDeSessao } from '../src/autenticacao/pkce.js';
import { PainelOrcamento } from '../src/componentes/PainelOrcamento.js';
import type { ResultadoDaConfig } from '../src/config.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const HASH_VALIDO = `0x${'ab'.repeat(32)}`;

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

describe('PainelOrcamento', () => {
  it('exibe referência inicial antes de existir uma tarefa', () => {
    render(
      <PainelOrcamento
        resumo={null}
        tetoTexto="0,05"
        atualizando={false}
        erroAtualizacao={null}
        desabilitado={false}
        onAtualizar={vi.fn()}
      />,
    );

    expect(screen.getByText('0,05 USDC')).toBeInTheDocument();
    expect(screen.getByText(/Bilheteria \(vagas ao vivo\): 0,03 USDC/)).toBeInTheDocument();
  });

  it('exibe compras com link validado do Basescan, avisos e ignora hash inválido', () => {
    const resumo: Resumo = {
      tarefaId: TAREFA_ID,
      teto: 50_000n,
      disponivel: 0n,
      reservado: 0n,
      gastoConfirmado: 50_000n,
      compras: [
        {
          reservaId: 'r1',
          rota: 'bilheteria',
          valor: 30_000n,
          estado: 'confirmada',
          hash: HASH_VALIDO,
        },
        {
          reservaId: 'r2',
          rota: 'mobilidade',
          valor: 20_000n,
          estado: 'incerta',
          hash: 'javascript:alert(1)',
        },
      ],
      avisos: ['Resumo sem conferência na blockchain agora.'],
    };

    render(
      <PainelOrcamento
        resumo={resumo}
        tetoTexto="0,05"
        atualizando={false}
        erroAtualizacao={null}
        desabilitado={false}
        onAtualizar={vi.fn()}
      />,
    );

    expect(screen.getByText('Bilheteria (tempo real)')).toBeInTheDocument();
    expect(screen.getByText('Mobilidade (trajeto)')).toBeInTheDocument();
    expect(screen.getByText('0,03 USDC')).toBeInTheDocument();
    expect(screen.getByText('0,02 USDC')).toBeInTheDocument();
    expect(screen.getByText('Resumo sem conferência na blockchain agora.')).toBeInTheDocument();

    const links = screen.getAllByRole('link', { name: /Ver na Base Sepolia/i });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `https://sepolia.basescan.org/tx/${HASH_VALIDO}`);
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('exibe estado vazio quando nenhuma compra foi feita', () => {
    const resumo: Resumo = {
      tarefaId: TAREFA_ID,
      teto: 50_000n,
      disponivel: 50_000n,
      reservado: 0n,
      gastoConfirmado: 0n,
      compras: [],
      avisos: [],
    };

    render(
      <PainelOrcamento
        resumo={resumo}
        tetoTexto="0,05"
        atualizando={false}
        erroAtualizacao={null}
        desabilitado={false}
        onAtualizar={vi.fn()}
      />,
    );

    expect(screen.getByText(/Nenhuma compra paga registrada/i)).toBeInTheDocument();
  });

  it('atualiza o resumo via GET /tarefas/{id} ao clicar em Atualizar resumo no App', async () => {
    const user = userEvent.setup();
    const armazenamento = createArmazenamento();
    const estado = { verificador: 'v'.repeat(43), state: 's'.repeat(43) };
    saveEstadoPendente(armazenamento, estado);

    const resumoSemCompra = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '50000',
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    };
    const resumoAtualizado = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '20000',
      reservado: '0',
      gastoConfirmado: '30000',
      compras: [
        {
          reservaId: 'r1',
          rota: 'bilheteria',
          valor: '30000',
          estado: 'confirmada',
          hash: HASH_VALIDO,
        },
      ],
      avisos: [],
    };

    const enviar = vi
      .fn<FetchHttp>()
      .mockResolvedValueOnce(createJsonResponse({ access_token: 'tok', token_type: 'Bearer' }, 200))
      .mockResolvedValueOnce(createJsonResponse(resumoSemCompra, 201))
      .mockResolvedValueOnce(
        createJsonResponse({ resposta: 'Vagas verificadas.', resumo: resumoSemCompra }, 200),
      )
      .mockResolvedValueOnce(createJsonResponse(resumoAtualizado, 200));

    render(
      <App
        config={CONFIG_OK}
        enviar={enviar}
        armazenamento={armazenamento}
        limparEndereco={vi.fn()}
        localizacao={{
          origin: 'http://localhost:5173',
          pathname: '/entrar',
          search: `?code=ok&state=${estado.state}`,
        }}
      />,
    );

    await user.click(await screen.findByRole('button', { name: /Fale com nosso agente/i }));

    await user.type(screen.getByLabelText('Descreva seu pedido de roteiro'), 'Barco hoje?');
    await user.click(screen.getByRole('button', { name: /Opções avançadas/i }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Atualizar resumo' })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: 'Atualizar resumo' }));

    await waitFor(() => {
      expect(screen.getByText('Bilheteria (tempo real)')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Ver na Base Sepolia/i })).toHaveAttribute(
      'href',
      `https://sepolia.basescan.org/tx/${HASH_VALIDO}`,
    );
  });
});
