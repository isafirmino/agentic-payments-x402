import { z } from 'zod';
import { cleanLinha } from './clean-texto.js';
import type { EnviarPedido, Pedido, ResultadoDoPedido } from './send-pedido.js';

export const PRAZO_DA_MENSAGEM_MS = 6 * 60 * 1000;
const PRAZO_DA_TAREFA_MS = 30_000;

const unidades = z
  .string()
  .regex(/^-?\d{1,30}$/)
  .transform(BigInt);

export const esquemaDoResumo = z.object({
  tarefaId: z.uuid(),
  teto: unidades,
  disponivel: unidades,
  reservado: unidades,
  gastoConfirmado: unidades,
  compras: z.array(
    z.object({
      rota: z.string(),
      valor: unidades,
      estado: z.string(),
      hash: z.string().optional(),
    }),
  ),
  avisos: z.array(z.string()),
});

const esquemaDaResposta = z.object({ resposta: z.string(), resumo: esquemaDoResumo.nullable() });
const esquemaDoErro = z.object({
  erro: z.object({ tipo: z.string(), motivo: z.string(), mensagem: z.string() }),
});
const esquemaDaFalhaDoAgente = z.object({
  erro: z.object({ tipo: z.literal('agente'), motivo: z.string(), mensagem: z.string() }),
  resumo: esquemaDoResumo.nullable(),
});

export type Resumo = z.infer<typeof esquemaDoResumo>;
export type RespostaDoAgente = z.infer<typeof esquemaDaResposta>;

export type FalhaDaApi =
  | { ok: false; motivo: 'interrompido' }
  | { ok: false; motivo: 'nao_autenticado' }
  | { ok: false; motivo: 'recusado' | 'incerto'; mensagem: string };

export type FalhaDaMensagem =
  | FalhaDaApi
  | { ok: false; motivo: 'agente'; mensagem: string; emAndamento: boolean; resumo: Resumo | null };

export type ResultadoDoResumo = { ok: true; resumo: Resumo } | FalhaDaApi;
export type ResultadoDaMensagem = { ok: true; resposta: RespostaDoAgente } | FalhaDaMensagem;

export interface ClienteDaApi {
  createTarefa: (teto: string | undefined) => Promise<ResultadoDoResumo>;
  getResumo: (tarefaId: string) => Promise<ResultadoDoResumo>;
  sendMensagem: (
    tarefaId: string,
    pergunta: string,
    interrupcao: AbortSignal,
  ) => Promise<ResultadoDaMensagem>;
}

const SEM_RESPOSTA = {
  rede: 'A conexão com a API falhou.',
  prazo: 'A API não respondeu a tempo.',
  tamanho: 'A resposta da API passou do tamanho aceito.',
} as const;

function classifyFalha(resultado: ResultadoDoPedido): FalhaDaApi {
  if (!resultado.ok) {
    return resultado.motivo === 'interrompido'
      ? { ok: false, motivo: 'interrompido' }
      : { ok: false, motivo: 'incerto', mensagem: SEM_RESPOSTA[resultado.motivo] };
  }
  if (resultado.status === 401) {
    return { ok: false, motivo: 'nao_autenticado' };
  }
  const corpo = esquemaDoErro.safeParse(resultado.corpo);
  const recusado = corpo.success && resultado.status >= 400 && resultado.status < 500;
  return {
    ok: false,
    motivo: recusado ? 'recusado' : 'incerto',
    mensagem:
      corpo.success && resultado.status >= 400
        ? cleanLinha(corpo.data.erro.mensagem)
        : `A API respondeu fora do formato esperado (status ${String(resultado.status)}).`,
  };
}

function readResumo(resultado: ResultadoDoPedido, status: number): ResultadoDoResumo {
  if (resultado.ok && resultado.status === status) {
    const corpo = esquemaDoResumo.safeParse(resultado.corpo);
    if (corpo.success) {
      return { ok: true, resumo: corpo.data };
    }
  }
  return classifyFalha(resultado);
}

function readMensagem(resultado: ResultadoDoPedido): ResultadoDaMensagem {
  if (resultado.ok && resultado.status === 200) {
    const corpo = esquemaDaResposta.safeParse(resultado.corpo);
    if (corpo.success) {
      return { ok: true, resposta: corpo.data };
    }
  }
  if (resultado.ok && resultado.status === 502) {
    const corpo = esquemaDaFalhaDoAgente.safeParse(resultado.corpo);
    if (corpo.success) {
      return {
        ok: false,
        motivo: 'agente',
        mensagem: cleanLinha(corpo.data.erro.mensagem),
        emAndamento: corpo.data.erro.motivo !== 'falha_no_turno',
        resumo: corpo.data.resumo,
      };
    }
  }
  return classifyFalha(resultado);
}

export function createClienteDaApi(
  enviar: EnviarPedido,
  urlDaApi: string,
  token: string,
): ClienteDaApi {
  const cabecalhos = { Authorization: `Bearer ${token}` };
  const buildPost = (caminho: string, corpo: unknown, prazoMs: number): Pedido => ({
    metodo: 'POST',
    url: `${urlDaApi}${caminho}`,
    cabecalhos: { ...cabecalhos, 'Content-Type': 'application/json' },
    corpo: JSON.stringify(corpo),
    prazoMs,
  });
  return {
    createTarefa: async (teto) =>
      readResumo(
        await enviar(buildPost('/tarefas', teto === undefined ? {} : { teto }, PRAZO_DA_TAREFA_MS)),
        201,
      ),
    getResumo: async (tarefaId) =>
      readResumo(
        await enviar({
          metodo: 'GET',
          url: `${urlDaApi}/tarefas/${tarefaId}`,
          cabecalhos,
          prazoMs: PRAZO_DA_TAREFA_MS,
        }),
        200,
      ),
    sendMensagem: async (tarefaId, pergunta, interrupcao) =>
      readMensagem(
        await enviar({
          ...buildPost(`/tarefas/${tarefaId}/mensagens`, { pergunta }, PRAZO_DA_MENSAGEM_MS),
          interrupcao,
        }),
      ),
  };
}
