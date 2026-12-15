import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAREFA, TAREFA_DE_OUTRO, buildCabecalhos, createCenario } from './apoio.js';

interface Exemplo {
  nome: string;
  pedido: { metodo: string; caminho: string; autenticado?: boolean; corpo?: unknown };
  resposta: { status: number; corpo: Record<string, unknown> };
}

interface Contrato {
  tarefaId: string;
  tarefaDeOutraPessoa?: string;
  exemplos: Exemplo[];
}

function readContrato(nome: string): Contrato {
  const url = new URL(`../../contrato/${nome}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Contrato;
}

const CONTRATO = readContrato('api.json');

function getResumo(contrato: Contrato): Record<string, unknown> | undefined {
  return contrato.exemplos.find(({ nome }) => nome === 'resumo_da_tarefa')?.resposta.corpo;
}

describe('contrato da API', () => {
  it('usa as tarefas do cenário de teste', () => {
    expect(CONTRATO.tarefaId).toBe(TAREFA);
    expect(CONTRATO.tarefaDeOutraPessoa).toBe(TAREFA_DE_OUTRO);
  });

  it.each(CONTRATO.exemplos)('$nome', async ({ pedido, resposta: esperada }) => {
    const { app } = createCenario();
    const resposta = await app.request(pedido.caminho, {
      method: pedido.metodo,
      headers: {
        ...(pedido.autenticado === true ? buildCabecalhos() : {}),
        ...(pedido.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(pedido.corpo === undefined ? {} : { body: JSON.stringify(pedido.corpo) }),
    });
    const corpo = (await resposta.json()) as Record<string, unknown>;
    expect(resposta.status).toBe(esperada.status);
    expect(corpo).toEqual(
      esperada.status === 201
        ? { ...esperada.corpo, tarefaId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string }
        : esperada.corpo,
    );
  });

  it('tem o mesmo resumo da tarefa que o contrato do buyer', () => {
    expect(getResumo(CONTRATO)).toBeDefined();
    expect(getResumo(CONTRATO)).toEqual(getResumo(readContrato('compras.json')));
  });
});
