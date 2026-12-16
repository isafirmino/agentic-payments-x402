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
import { esquemaDaOferta } from './oferta.js';
import type { OfertaDoAgente } from './oferta.js';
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
const textoDaConsulta = z
  .string()
  .regex(/^[a-z0-9:-]{1,64}$/)
  .exactOptional();

const esquemaDaEtapa = z.object({
  id: z.int().min(1).max(1000),
  acao: z.enum(['catalogo', 'agenda', 'bilheteria', 'mobilidade', 'indicacao']),
  situacao: z.enum(['iniciada', 'concluida', 'paga', 'incerta', 'bloqueada', 'repetida', 'falhou']),
  consulta: z.object({
    data: textoDaConsulta,
    de: textoDaConsulta,
    ate: textoDaConsulta,
    tipo: textoDaConsulta,
    atracao: textoDaConsulta,
    pessoas: z.int().min(1).max(999).exactOptional(),
    origem: textoDaConsulta,
    destino: textoDaConsulta,
    saida: textoDaConsulta,
    meio: textoDaConsulta,
  }),
  valor: unidades.exactOptional(),
  reservaId: z.string().regex(ID_DA_TAREFA).exactOptional(),
});

export type EtapaDoAgente = z.infer<typeof esquemaDaEtapa>;
export type EventoParcial = { texto: string } | { etapa: EtapaDoAgente };
export type ReceberEvento = (evento: EventoParcial) => void;

const esquemaDoEvento = z.union([
  z.string(),
  z.object({ etapa: esquemaDaEtapa }),
  z.object({ oferta: esquemaDaOferta }),
  z.object({ resumo: esquemaDoResumo.nullable() }),
  esquemaDoErro,
]);

export type MotivoDaFalhaDoAgente =
  'turno_em_andamento' | 'fora_do_ar' | 'prazo' | 'resposta_invalida' | 'falha_no_turno';

export type ResultadoDoTurno =
  | { ok: true; resposta: string; resumo: ResumoDaTarefa | null; oferta?: OfertaDoAgente }
  | { ok: false; motivo: MotivoDaFalhaDoAgente; resumo: ResumoDaTarefa | null };

export interface PedidoDoTurno {
  tarefaId: string;
  pergunta: string;
  saldoCentavos?: number;
}

export type InvocarAgente = (
  pedido: PedidoDoTurno,
  aoReceber?: ReceberEvento,
) => Promise<ResultadoDoTurno>;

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

function parseJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

class LeitorDoFluxo {
  private readonly decodificador = new TextDecoder();
  private pendente = '';
  private tamanho = 0;
  private resposta = '';
  private respostaAntesDoCartao = '';
  private resumo: ResumoDaTarefa | null | undefined;
  private oferta: OfertaDoAgente | undefined;
  private falha: MotivoDaFalhaDoAgente | undefined;

  constructor(
    private readonly tarefaId: string,
    private readonly aoReceber: ReceberEvento,
  ) {}

  receive(parte: Uint8Array): boolean {
    this.tamanho += parte.byteLength;
    if (this.tamanho > TAMANHO_MAXIMO_DO_FLUXO) {
      return false;
    }
    const linhas = (this.pendente + this.decodificador.decode(parte, { stream: true })).split('\n');
    this.pendente = linhas.pop() ?? '';
    for (const linha of linhas) {
      this.readLinha(linha);
    }
    return true;
  }

  finish(): ResultadoDoTurno {
    this.readLinha(this.pendente + this.decodificador.decode());
    if (this.falha !== undefined) {
      return falhar(this.falha, this.resumo);
    }
    return this.resumo === undefined
      ? falhar('resposta_invalida')
      : {
          ok: true,
          resposta: this.resposta.trim() === '' ? this.respostaAntesDoCartao : this.resposta,
          resumo: this.resumo,
          ...(this.oferta === undefined ? {} : { oferta: this.oferta }),
        };
  }

  private readLinha(linha: string): void {
    if (!linha.startsWith('data: ')) {
      return;
    }
    const evento = esquemaDoEvento.safeParse(parseJson(linha.slice('data: '.length)));
    if (!evento.success || this.resumo !== undefined) {
      this.falha ??= 'resposta_invalida';
    } else if (typeof evento.data === 'string') {
      this.resposta += evento.data;
      this.sendParcial({ texto: evento.data });
    } else if ('etapa' in evento.data) {
      if (evento.data.etapa.situacao === 'iniciada') {
        this.respostaAntesDoCartao =
          evento.data.etapa.acao === 'indicacao' ? this.resposta || this.respostaAntesDoCartao : '';
        this.resposta = '';
      }
      this.sendParcial({ etapa: evento.data.etapa });
    } else if ('oferta' in evento.data) {
      this.oferta = evento.data.oferta;
    } else if ('erro' in evento.data) {
      this.falha ??=
        evento.data.erro.tipo === 'turno_em_andamento' ? 'turno_em_andamento' : 'falha_no_turno';
    } else if (evento.data.resumo === null || evento.data.resumo.tarefaId === this.tarefaId) {
      this.resumo = evento.data.resumo;
    } else {
      this.falha ??= 'resposta_invalida';
    }
  }

  private sendParcial(evento: EventoParcial): void {
    if (this.falha === undefined) {
      this.aoReceber(evento);
    }
  }
}

async function readTurno(
  corpo: AsyncIterable<Uint8Array>,
  tarefaId: string,
  aoReceber: ReceberEvento = () => undefined,
): Promise<ResultadoDoTurno | undefined> {
  const leitor = new LeitorDoFluxo(tarefaId, aoReceber);
  for await (const parte of corpo) {
    if (!leitor.receive(parte)) {
      return undefined;
    }
  }
  return leitor.finish();
}

export function createInvocador({
  url,
  buscar = fetch,
  prazoMs = PRAZO_DO_TURNO_MS,
}: OpcoesDoAgente): InvocarAgente {
  return async (pedido, aoReceber) => {
    const { tarefaId } = pedido;
    const sinal = AbortSignal.timeout(prazoMs);
    try {
      const resposta = await buscar(`${url}/invocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [CABECALHO_DA_SESSAO]: tarefaId },
        body: JSON.stringify(pedido),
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
      const corpo = (resposta.body ?? []) as AsyncIterable<Uint8Array>;
      return (await readTurno(corpo, tarefaId, aoReceber)) ?? falhar('resposta_invalida');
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

  return async (pedido, aoReceber) => {
    const { tarefaId } = pedido;
    const sinal = AbortSignal.timeout(prazoMs);
    try {
      const resposta = await invocar(
        {
          agentRuntimeArn: runtimeArn,
          runtimeSessionId: tarefaId,
          contentType: 'application/json',
          accept: 'text/event-stream',
          payload: new TextEncoder().encode(JSON.stringify(pedido)),
        },
        sinal,
      );
      const status = resposta.statusCode ?? 200;
      const tipo = resposta.contentType ?? '';
      if (status !== 200 || !tipo.startsWith('text/event-stream')) {
        await closeFluxoAgentCore(resposta.response);
        return falhar(status >= 500 || status === 429 ? 'fora_do_ar' : 'resposta_invalida');
      }
      if (resposta.response === undefined) {
        return falhar('resposta_invalida');
      }
      const corpo = resposta.response as AsyncIterable<Uint8Array>;
      const turno = await readTurno(corpo, tarefaId, aoReceber);
      if (turno === undefined) {
        await closeFluxoAgentCore(resposta.response);
        return falhar('resposta_invalida');
      }
      return turno;
    } catch {
      return falhar(sinal.aborted ? 'prazo' : 'fora_do_ar');
    }
  };
}
