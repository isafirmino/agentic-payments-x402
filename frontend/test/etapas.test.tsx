import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createClienteDaApi } from '../src/api/cliente.js';
import type { EtapaDoAgente, ProgressoDaResposta } from '../src/api/cliente.js';
import type { FetchHttp } from '../src/autenticacao/cognito.js';
import { EtapasDoAgente } from '../src/componentes/EtapasDoAgente.js';
import { closeEtapas } from '../src/dominio/etapa.js';

const TAREFA = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const RESERVA = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
const EXEMPLOS = (
  JSON.parse(readFileSync('../contrato/fluxo.json', 'utf8')) as {
    exemplos: { nome: string; eventos: unknown[] }[];
  }
).exemplos;
const EVENTOS = EXEMPLOS.slice(0, 1).flatMap(({ eventos }) => eventos);

function createFluxo(eventos: readonly unknown[], tamanho = 7): Response {
  const bytes = new TextEncoder().encode(
    eventos.map((evento) => `data: ${JSON.stringify(evento)}\n\n`).join(''),
  );
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controle) {
        for (let inicio = 0; inicio < bytes.length; inicio += tamanho) {
          controle.enqueue(bytes.slice(inicio, inicio + tamanho));
        }
        controle.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  );
}

async function sendComFluxo(eventos: readonly unknown[]) {
  const enviar = vi.fn<FetchHttp>().mockResolvedValue(createFluxo(eventos));
  const progressos: ProgressoDaResposta[] = [];
  const resultado = await createClienteDaApi(enviar, 'http://127.0.0.1:3002', 'tok').sendMensagem(
    TAREFA,
    'Barco hoje?',
    (progresso) => progressos.push(progresso),
  );
  return { enviar, progressos, resultado };
}

function buildEtapa(extra: Partial<EtapaDoAgente>): EtapaDoAgente {
  return {
    id: 1,
    acao: 'bilheteria',
    situacao: 'paga',
    consulta: { tipo: 'barco', pessoas: 4 },
    ...extra,
  };
}

describe('leitura do fluxo da API', () => {
  it('segue o exemplo do contrato, mesmo partido em pedaços', async () => {
    const { enviar, progressos, resultado } = await sendComFluxo(EVENTOS);
    expect(new Headers(enviar.mock.calls[0]?.[1].headers).get('Accept')).toBe('text/event-stream');
    expect(progressos.map(({ etapas }) => etapas[0]?.situacao)).toEqual([
      'iniciada',
      'paga',
      'paga',
    ]);
    expect(progressos.at(-1)?.etapas).toHaveLength(1);
    expect(resultado).toMatchObject({
      ok: true,
      resposta: { resposta: 'Há vagas às 15h.', resumo: { gastoConfirmado: 30_000n } },
    });
  });

  it('entrega o passeio indicado no fim do fluxo', async () => {
    const eventos = EXEMPLOS.filter(({ nome }) => nome === 'turno_com_oferta').flatMap(
      (exemplo) => exemplo.eventos,
    );
    const { resultado } = await sendComFluxo(eventos);
    expect(resultado).toMatchObject({
      ok: true,
      resposta: { oferta: { atracao: 'barco-baia', horario: '16:00', totalCentavos: 52_800 } },
    });
  });

  it('descarta o que o modelo escreve antes de uma consulta', async () => {
    const { progressos, resultado } = await sendComFluxo([
      { texto: 'Vou comprar a bilheteria.' },
      ...EVENTOS,
    ]);
    expect(progressos.at(-1)?.texto).toBe('Há vagas às 15h.');
    expect(resultado).toMatchObject({ resposta: { resposta: 'Há vagas às 15h.' } });
  });

  it('trata fluxo cortado como incerto e falha no fim como falha do agente', async () => {
    const cortado = await sendComFluxo(EVENTOS.slice(0, 3));
    expect(cortado.resultado).toMatchObject({ ok: false, motivo: 'incerto' });
    const erro = { tipo: 'agente', motivo: 'prazo', mensagem: 'Demorou demais.' };
    const falha = await sendComFluxo([EVENTOS[0], { fim: { erro, resumo: null } }]);
    expect(falha.resultado).toEqual({
      ok: false,
      motivo: 'agente',
      mensagem: 'Demorou demais.',
      emAndamento: true,
      resumo: null,
    });
  });
});

describe('etapas do agente na tela', () => {
  it('diz o que foi comprado, de quem, para quê e liga ao pagamento', () => {
    const hash = `0x${'11'.repeat(32)}`;
    render(
      <EtapasDoAgente
        etapas={[
          buildEtapa({ id: 1, acao: 'catalogo', situacao: 'concluida', consulta: {} }),
          buildEtapa({ id: 2, reservaId: RESERVA, valor: 30_000n }),
          buildEtapa({
            id: 3,
            acao: 'mobilidade',
            situacao: 'bloqueada',
            consulta: {
              origem: 'museu-historico',
              destino: 'barco-baia',
              saida: '14:00',
              meio: 'carro',
            },
          }),
        ]}
        compras={[
          { reservaId: RESERVA, rota: 'bilheteria', valor: 30_000n, estado: 'confirmada', hash },
        ]}
      />,
    );
    const itens = screen.getAllByRole('listitem');
    expect(itens[0]).toHaveTextContent(/Consultou a lista de passeios e fornecedores.*grátis/);
    expect(itens[1]).toHaveTextContent(
      /Comprou da Bilheteria as vagas e os preços de hoje.*passeio de barco · para 4 pessoas.*0,03 USDC/,
    );
    expect(itens[2]).toHaveTextContent(
      /Não comprou da Mobilidade o tempo de trajeto: passaria do seu teto.*Museu Histórico → Passeio de barco pela baía · de carro · saindo às 14:00/,
    );
    expect(screen.getByRole('link', { name: /Ver pagamento/ })).toHaveAttribute(
      'href',
      `https://sepolia.basescan.org/tx/${hash}`,
    );
    expect(screen.getByText(/Nenhum ingresso ou lugar foi reservado/)).toBeInTheDocument();
  });

  it.each<[EtapaDoAgente['situacao'], RegExp]>([
    ['iniciada', /^Comprando da Agenda/],
    ['incerta', /pagamento ainda sem confirmação/],
    ['repetida', /^Já tinha pedido à Agenda.*nada foi pago de novo/],
    ['falhou', /^Não conseguiu comprar/],
  ])('situação %s não diz que pagou', (situacao, texto) => {
    render(
      <EtapasDoAgente
        etapas={[
          buildEtapa({
            acao: 'agenda',
            situacao,
            consulta: { de: '2026-12-16', ate: '2026-12-20' },
          }),
        ]}
        compras={[]}
      />,
    );
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByText('de 16/12 a 20/12')).toBeInTheDocument();
    expect(screen.queryByText('Pagamento confirmado')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nenhum ingresso/)).not.toBeInTheDocument();
  });

  it('acompanha o estado mais novo da compra no resumo', () => {
    const etapa = buildEtapa({ situacao: 'incerta', reservaId: RESERVA });
    const compra = { reservaId: RESERVA, rota: 'bilheteria', valor: 30_000n };
    const { rerender } = render(
      <EtapasDoAgente etapas={[etapa]} compras={[{ ...compra, estado: 'confirmada' }]} />,
    );
    expect(screen.getByText('Pagamento confirmado')).toBeInTheDocument();
    rerender(<EtapasDoAgente etapas={[etapa]} compras={[{ ...compra, estado: 'liberada' }]} />);
    expect(screen.getByText('Não concluída')).toBeInTheDocument();
  });

  it('fecha como incerta a compra que ficou sem desfecho', () => {
    expect(
      closeEtapas([
        buildEtapa({ situacao: 'iniciada' }),
        buildEtapa({ id: 2, acao: 'catalogo', situacao: 'iniciada' }),
        buildEtapa({ id: 3 }),
      ]).map(({ situacao }) => situacao),
    ).toEqual(['incerta', 'falhou', 'paga']);
  });
});
