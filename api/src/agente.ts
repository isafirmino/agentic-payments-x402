import {
  BedrockAgentCoreClient,
  InvokeAgentRuntimeCommand,
} from '@aws-sdk/client-bedrock-agentcore';
import type {
  InvokeAgentRuntimeCommandInput,
  InvokeAgentRuntimeCommandOutput,
} from '@aws-sdk/client-bedrock-agentcore';
import { REGIAO } from 'buyer/src/config.js';
import { ID_DA_TAREFA } from 'buyer/src/tarefa.js';
import { z } from 'zod';
import type { ResumoDaTarefa } from './resumo.js';

export const PRAZO_DO_TURNO_MS = 290_000;
export const TAMANHO_MAXIMO_DO_FLUXO = 1024 * 1024;
const CABECALHO_DA_SESSAO = 'X-Amzn-Bedrock-AgentCore-Runtime-Session-Id';

const unidades = z.string().regex(/^\d{1,9}$/);

const esquemaDoResumo: z.ZodType<ResumoDaTarefa> = z.object({
  tarefaId: z.string().regex(ID_DA_TAREFA),
  teto: unidades,
  disponivel: unidades,
  reservado: unidades,
  gastoConfirmado: unidades,
  compras: z
    .array(
      z.object({
        reservaId: z.string().regex(ID_DA_TAREFA),
        rota: z.enum(['agenda', 'bilheteria', 'mobilidade']),
        valor: unidades,
        estado: z.enum(['pendente', 'incerta', 'confirmada', 'liberada', 'desconhecido']),
        criadaEm: z.string().max(40),
        hash: z
          .string()
          .regex(/^0x[0-9a-f]{64}$/)
          .exactOptional(),
      }),
    )
    .max(200),
  avisos: z.array(z.string().max(300)).max(20),
});

const esquemaDoErro = z.object({ erro: z.object({ tipo: z.string().regex(/^[a-z_]{1,40}$/) }) });
const esquemaDoEvento = z.union([
  z.string(),
  z.object({ resumo: esquemaDoResumo.nullable() }),
  esquemaDoErro,
]);

export type MotivoDaFalhaDoAgente =
  'turno_em_andamento' | 'fora_do_ar' | 'prazo' | 'resposta_invalida' | 'falha_no_turno';

export type ResultadoDoTurno =
  | { ok: true; resposta: string; resumo: ResumoDaTarefa | null }
  | { ok: false; motivo: MotivoDaFalhaDoAgente; resumo: ResumoDaTarefa | null };

export interface PedidoDoTurno {
  tarefaId: string;
  pergunta: string;
}

export type InvocarAgente = (pedido: PedidoDoTurno) => Promise<ResultadoDoTurno>;

export interface OpcoesDoAgente {
  url: string;
  buscar?: typeof fetch;
  prazoMs?: number;
}

function falhar(
  motivo: MotivoDaFalhaDoAgente,
  resumo: ResumoDaTarefa | null = null,
): ResultadoDoTurno {
  return { ok: false, motivo, resumo };
}

async function readFluxo(resposta: Response): Promise<string | undefined> {
  const partes: Uint8Array[] = [];
  let tamanho = 0;
  const corpo = (resposta.body ?? []) as AsyncIterable<Uint8Array>;
  for await (const parte of corpo) {
    tamanho += parte.byteLength;
    if (tamanho > TAMANHO_MAXIMO_DO_FLUXO) {
      return undefined;
    }
    partes.push(parte);
  }
  return Buffer.concat(partes).toString('utf8');
}

function parseJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

export function parseFluxo(fluxo: string, tarefaId: string): ResultadoDoTurno {
  let resposta = '';
  let resumo: ResumoDaTarefa | null | undefined;
  let falha: MotivoDaFalhaDoAgente | undefined;
  for (const linha of fluxo.split('\n').filter((texto) => texto.startsWith('data: '))) {
    const evento = esquemaDoEvento.safeParse(parseJson(linha.slice('data: '.length)));
    if (!evento.success || resumo !== undefined) {
      falha ??= 'resposta_invalida';
    } else if (typeof evento.data === 'string') {
      resposta += evento.data;
    } else if ('erro' in evento.data) {
      falha ??=
        evento.data.erro.tipo === 'turno_em_andamento' ? 'turno_em_andamento' : 'falha_no_turno';
    } else if (evento.data.resumo === null || evento.data.resumo.tarefaId === tarefaId) {
      resumo = evento.data.resumo;
    } else {
      falha ??= 'resposta_invalida';
    }
  }
  if (falha !== undefined) {
    return falhar(falha, resumo);
  }
  return resumo === undefined ? falhar('resposta_invalida') : { ok: true, resposta, resumo };
}

export function createInvocador({
  url,
  buscar = fetch,
  prazoMs = PRAZO_DO_TURNO_MS,
}: OpcoesDoAgente): InvocarAgente {
  return async ({ tarefaId, pergunta }) => {
    const sinal = AbortSignal.timeout(prazoMs);
    try {
      const resposta = await buscar(`${url}/invocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [CABECALHO_DA_SESSAO]: tarefaId },
        body: JSON.stringify({ tarefaId, pergunta }),
        redirect: 'error',
        signal: sinal,
      });
      const tipo = resposta.headers.get('Content-Type') ?? '';
      if (resposta.status !== 200 || !tipo.startsWith('text/event-stream')) {
        await resposta.body?.cancel();
        return falhar(
          resposta.status >= 500 || resposta.status === 429 ? 'fora_do_ar' : 'resposta_invalida',
        );
      }
      const fluxo = await readFluxo(resposta);
      return fluxo === undefined ? falhar('resposta_invalida') : parseFluxo(fluxo, tarefaId);
    } catch {
      return falhar(sinal.aborted ? 'prazo' : 'fora_do_ar');
    }
  };
}

export interface OpcoesDoAgentCore {
  runtimeArn: string;
  regiao?: string;
  enviar?: (
    entrada: InvokeAgentRuntimeCommandInput,
    sinal: AbortSignal,
  ) => Promise<InvokeAgentRuntimeCommandOutput>;
  prazoMs?: number;
}

async function closeFluxoAgentCore(
  corpo: InvokeAgentRuntimeCommandOutput['response'],
): Promise<void> {
  if (corpo === undefined || typeof corpo !== 'object') {
    return;
  }
  if ('cancel' in corpo && typeof corpo.cancel === 'function') {
    await (corpo.cancel as () => Promise<void>)().catch(() => undefined);
  } else if ('destroy' in corpo && typeof corpo.destroy === 'function') {
    (corpo.destroy as () => void)();
  }
}

async function readFluxoAgentCore(
  corpo: InvokeAgentRuntimeCommandOutput['response'],
): Promise<string | undefined> {
  if (corpo === undefined) {
    return undefined;
  }
  const partes: Uint8Array[] = [];
  let tamanho = 0;
  for await (const trecho of corpo as AsyncIterable<Uint8Array>) {
    tamanho += trecho.byteLength;
    if (tamanho > TAMANHO_MAXIMO_DO_FLUXO) {
      await closeFluxoAgentCore(corpo);
      return undefined;
    }
    partes.push(trecho);
  }
  return Buffer.concat(partes).toString('utf8');
}

export function createInvocadorAgentCore({
  runtimeArn,
  regiao = REGIAO,
  enviar,
  prazoMs = PRAZO_DO_TURNO_MS,
}: OpcoesDoAgentCore): InvocarAgente {
  let invocar: NonNullable<OpcoesDoAgentCore['enviar']>;
  if (enviar === undefined) {
    const clienteAws = new BedrockAgentCoreClient({ region: regiao, maxAttempts: 1 });
    invocar = (entrada, sinal) =>
      clienteAws.send(new InvokeAgentRuntimeCommand(entrada), {
        abortSignal: sinal,
      });
  } else {
    invocar = enviar;
  }

  return async ({ tarefaId, pergunta }) => {
    const sinal = AbortSignal.timeout(prazoMs);
    try {
      const resposta = await invocar(
        {
          agentRuntimeArn: runtimeArn,
          runtimeSessionId: tarefaId,
          contentType: 'application/json',
          accept: 'text/event-stream',
          payload: new TextEncoder().encode(JSON.stringify({ tarefaId, pergunta })),
        },
        sinal,
      );
      const status = resposta.statusCode ?? 200;
      const tipo = resposta.contentType ?? '';
      if (status !== 200 || !tipo.startsWith('text/event-stream')) {
        await closeFluxoAgentCore(resposta.response);
        return falhar(status >= 500 || status === 429 ? 'fora_do_ar' : 'resposta_invalida');
      }
      const fluxo = await readFluxoAgentCore(resposta.response);
      return fluxo === undefined ? falhar('resposta_invalida') : parseFluxo(fluxo, tarefaId);
    } catch {
      return falhar(sinal.aborted ? 'prazo' : 'fora_do_ar');
    }
  };
}
