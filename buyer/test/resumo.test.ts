import { describe, expect, it } from 'vitest';
import { formatResumoDaConferencia, formatSaldoDaTarefa } from '../src/resumo.js';

describe('resumo da tarefa', () => {
  it('mostra os saldos em USDC', () => {
    expect(
      formatSaldoDaTarefa({
        teto: 30_000n,
        disponivel: 0n,
        reservado: 0n,
        gastoConfirmado: 30_000n,
      }),
    ).toBe('Teto 0,03 USDC: 0,03 gasto confirmado, 0,00 reservado, 0,00 disponível.');
  });

  it('mostra o resultado da conferência', () => {
    expect(
      formatResumoDaConferencia('t1', {
        confirmadas: 1,
        liberadas: 2,
        aguardando: 3,
        mantidas: 4,
        hashes: 5,
        avisos: ['x'],
      }),
    ).toBe(
      'Conferência da tarefa t1: 1 confirmada(s), 2 liberada(s), 3 aguardando o prazo, 4 mantida(s) por falha do RPC, 5 hash(es) gravado(s).',
    );
  });
});
