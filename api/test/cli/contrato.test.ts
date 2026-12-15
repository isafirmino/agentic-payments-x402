import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createClienteDaApi } from '../../src/cli/cliente.js';
import { TAREFA } from '../apoio.js';
import { URL_DA_API, buildResposta } from './apoio.js';

interface Exemplo {
  nome: string;
  pedido: { metodo: string; caminho: string };
  resposta: { status: number; corpo: unknown };
}

const SO_DA_TELA = /^(passageiro|reserva|cancelamento)_/;
const { exemplos: todos } = JSON.parse(
  readFileSync(new URL('../../../contrato/api.json', import.meta.url), 'utf8'),
) as { exemplos: Exemplo[] };
const exemplos = todos.filter(({ nome }) => !SO_DA_TELA.test(nome));

const ESPERADO: Record<string, object> = {
  tarefa_criada: { ok: true },
  tarefa_criada_com_teto_padrao: { ok: true },
  teto_acima_do_maximo: { ok: false, motivo: 'recusado' },
  campo_a_mais: { ok: false, motivo: 'recusado' },
  sem_token: { ok: false, motivo: 'nao_autenticado' },
  resumo_da_tarefa: { ok: true },
  tarefa_inexistente: { ok: false, motivo: 'recusado' },
  tarefa_de_outra_pessoa: { ok: false, motivo: 'recusado' },
  mensagem_respondida: { ok: true },
  mensagem_com_resumo_gravado: { ok: true },
  mensagem_com_campo_a_mais: { ok: false, motivo: 'recusado' },
  mensagem_com_falha_do_agente: { ok: false, motivo: 'agente', emAndamento: false },
  mensagem_com_prazo_vencido: { ok: false, motivo: 'agente', emAndamento: true },
  mensagem_com_conversa_ocupada: { ok: false, motivo: 'recusado' },
};

describe('CLI com as respostas do contrato', () => {
  it('cobre todos os exemplos', () => {
    expect(exemplos.map(({ nome }) => nome).sort()).toEqual(Object.keys(ESPERADO).sort());
  });

  it.each(exemplos)('$nome', async ({ nome, pedido, resposta }) => {
    const cliente = createClienteDaApi(
      () => Promise.resolve(buildResposta(resposta.status, resposta.corpo)),
      URL_DA_API,
      'token',
    );
    const ler = (): Promise<object> => {
      if (pedido.caminho.endsWith('/mensagens')) {
        return cliente.sendMensagem(TAREFA, 'oi', new AbortController().signal);
      }
      return pedido.metodo === 'GET' ? cliente.getResumo(TAREFA) : cliente.createTarefa(undefined);
    };
    expect(await ler()).toMatchObject(ESPERADO[nome] ?? {});
  });
});
