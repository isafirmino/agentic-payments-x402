import { z } from 'zod';
import type { FetchHttp } from '../autenticacao/cognito.js';

export const PRAZO_DA_MENSAGEM_MS = 6 * 60 * 1000;
const PRAZO_DA_TAREFA_MS = 30_000;
export const LIMITE_DA_PERGUNTA = 2000;

const CARACTERES_DE_CONTROLE_LINHA = /\p{Cc}|\p{Cf}/gu;
const CARACTERES_DE_CONTROLE_TEXTO = /[\p{Cc}\p{Cf}]/gu;

function cleanLinha(texto: string): string {
  return texto.replace(CARACTERES_DE_CONTROLE_LINHA, ' ').replace(/\s+/g, ' ').trim();
}

function cleanTexto(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(CARACTERES_DE_CONTROLE_TEXTO, (caractere) => (caractere === '\n' ? '\n' : ''))
    .trim();
}

const unidades = z
  .string()
  .regex(/^-?\d{1,30}$/)
  .transform(BigInt);

export const esquemaDaCompra = z.object({
  reservaId: z.string().optional(),
  rota: z.string(),
  valor: unidades,
  estado: z.string(),
  criadaEm: z.string().optional(),
  hash: z.string().optional(),
});

export const esquemaDoResumo = z.object({
  tarefaId: z.uuid(),
  teto: unidades,
  disponivel: unidades,
  reservado: unidades,
  gastoConfirmado: unidades,
  compras: z.array(esquemaDaCompra),
  avisos: z.array(z.string()),
});

const esquemaDaResposta = z.object({
  resposta: z.string(),
  resumo: esquemaDoResumo.nullable(),
});

const esquemaDoErro = z.object({
  erro: z.object({
    tipo: z.string(),
    motivo: z.string(),
    mensagem: z.string(),
  }),
});

const esquemaDaFalhaDoAgente = z.object({
  erro: z.object({
    tipo: z.literal('agente'),
    motivo: z.string(),
    mensagem: z.string(),
  }),
  resumo: esquemaDoResumo.nullable(),
});

export type Compra = z.infer<typeof esquemaDaCompra>;
export type Resumo = z.infer<typeof esquemaDoResumo>;
export type RespostaDoAgente = z.infer<typeof esquemaDaResposta>;

export type FalhaDaApi =
  | { ok: false; motivo: 'nao_autenticado' }
  | { ok: false; motivo: 'recusado' | 'incerto'; mensagem: string };

export type FalhaDaMensagem =
  | FalhaDaApi
  | {
      ok: false;
      motivo: 'agente';
      mensagem: string;
      emAndamento: boolean;
      resumo: Resumo | null;
    };

export type ResultadoDoResumo = { ok: true; resumo: Resumo } | FalhaDaApi;
export type ResultadoDaMensagem = { ok: true; resposta: RespostaDoAgente } | FalhaDaMensagem;

export interface ClienteDaApi {
  createTarefa: (teto: string | undefined) => Promise<ResultadoDoResumo>;
  getResumo: (tarefaId: string) => Promise<ResultadoDoResumo>;
  sendMensagem: (tarefaId: string, pergunta: string) => Promise<ResultadoDaMensagem>;
}

type RespostaHttp =
  { ok: true; status: number; corpo: unknown } | { ok: false; motivo: 'rede' | 'prazo' };

async function sendPedido(
  enviar: FetchHttp,
  url: string,
  opcoes: {
    metodo: 'GET' | 'POST';
    token: string;
    corpo?: unknown;
    prazoMs: number;
  },
): Promise<RespostaHttp> {
  const cabecalhos: Record<string, string> = {
    Authorization: `Bearer ${opcoes.token}`,
  };
  const init: RequestInit = {
    method: opcoes.metodo,
    headers: cabecalhos,
    redirect: 'error',
    signal: AbortSignal.timeout(opcoes.prazoMs),
  };
  if (opcoes.corpo !== undefined) {
    cabecalhos['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opcoes.corpo);
  }

  let resposta: Response;
  try {
    resposta = await enviar(url, init);
  } catch (erro) {
    const prazo = erro instanceof DOMException && erro.name === 'TimeoutError';
    return { ok: false, motivo: prazo ? 'prazo' : 'rede' };
  }

  let corpo: unknown;
  try {
    corpo = await resposta.json();
  } catch {
    corpo = null;
  }

  return { ok: true, status: resposta.status, corpo };
}

function classifyFalha(resultado: RespostaHttp): FalhaDaApi {
  if (!resultado.ok) {
    return {
      ok: false,
      motivo: 'incerto',
      mensagem:
        resultado.motivo === 'prazo'
          ? 'A API não respondeu a tempo. Confira no resumo se houve compra.'
          : 'A conexão com a API falhou. Confira no resumo se houve compra.',
    };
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

function readResumo(resultado: RespostaHttp, statusEsperado: number): ResultadoDoResumo {
  if (resultado.ok && resultado.status === statusEsperado) {
    const analisado = esquemaDoResumo.safeParse(resultado.corpo);
    if (analisado.success) {
      return {
        ok: true,
        resumo: {
          ...analisado.data,
          avisos: analisado.data.avisos.map(cleanLinha),
        },
      };
    }
  }
  return classifyFalha(resultado);
}

function readMensagem(resultado: RespostaHttp): ResultadoDaMensagem {
  if (resultado.ok && resultado.status === 200) {
    const analisado = esquemaDaResposta.safeParse(resultado.corpo);
    if (analisado.success) {
      return {
        ok: true,
        resposta: {
          resposta: cleanTexto(analisado.data.resposta),
          resumo:
            analisado.data.resumo === null
              ? null
              : {
                  ...analisado.data.resumo,
                  avisos: analisado.data.resumo.avisos.map(cleanLinha),
                },
        },
      };
    }
  }
  if (resultado.ok && resultado.status === 502) {
    const analisado = esquemaDaFalhaDoAgente.safeParse(resultado.corpo);
    if (analisado.success) {
      return {
        ok: false,
        motivo: 'agente',
        mensagem: cleanLinha(analisado.data.erro.mensagem),
        emAndamento: analisado.data.erro.motivo !== 'falha_no_turno',
        resumo:
          analisado.data.resumo === null
            ? null
            : {
                ...analisado.data.resumo,
                avisos: analisado.data.resumo.avisos.map(cleanLinha),
              },
      };
    }
  }
  return classifyFalha(resultado);
}

export function createClienteDaApi(enviar: FetchHttp, apiUrl: string, token: string): ClienteDaApi {
  return {
    createTarefa: async (teto) =>
      readResumo(
        await sendPedido(enviar, `${apiUrl}/tarefas`, {
          metodo: 'POST',
          token,
          corpo: teto === undefined ? {} : { teto },
          prazoMs: PRAZO_DA_TAREFA_MS,
        }),
        201,
      ),
    getResumo: async (tarefaId) =>
      readResumo(
        await sendPedido(enviar, `${apiUrl}/tarefas/${encodeURIComponent(tarefaId)}`, {
          metodo: 'GET',
          token,
          prazoMs: PRAZO_DA_TAREFA_MS,
        }),
        200,
      ),
    sendMensagem: async (tarefaId, pergunta) =>
      readMensagem(
        await sendPedido(enviar, `${apiUrl}/tarefas/${encodeURIComponent(tarefaId)}/mensagens`, {
          metodo: 'POST',
          token,
          corpo: { pergunta },
          prazoMs: PRAZO_DA_MENSAGEM_MS,
        }),
      ),
  };
}
