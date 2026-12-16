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

const centavos = z.number().int().min(0);

const esquemaDoPasseio = z.object({
  id: z.uuid(),
  atracao: z.string().max(64),
  nome: z.string().max(120).transform(cleanLinha),
  data: z.iso.date(),
  horario: z.string().regex(/^\d{2}:\d{2}$/),
  pessoas: z.number().int().min(1),
  precoPorPessoaCentavos: centavos,
  totalCentavos: centavos,
});

const esquemaDaOferta = esquemaDoPasseio.extend({ vagas: z.number().int().min(1) });

const esquemaDoPassageiro = z.object({
  saldoCentavos: centavos,
  reservas: z.array(
    esquemaDoPasseio.extend({
      codigo: z.string().max(20),
      estado: z.enum(['confirmada', 'cancelada']),
      criadaEm: z.string(),
    }),
  ),
});

const esquemaDaResposta = z.object({
  resposta: z.string(),
  resumo: esquemaDoResumo.nullable(),
  oferta: esquemaDaOferta.optional(),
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

const textoDaConsulta = z.string().max(64).optional();

const esquemaDaEtapa = z.object({
  id: z.number().int(),
  acao: z.enum(['catalogo', 'agenda', 'bilheteria', 'mobilidade', 'indicacao']),
  situacao: z.enum(['iniciada', 'concluida', 'paga', 'incerta', 'bloqueada', 'repetida', 'falhou']),
  consulta: z.object({
    data: textoDaConsulta,
    de: textoDaConsulta,
    ate: textoDaConsulta,
    tipo: textoDaConsulta,
    atracao: textoDaConsulta,
    pessoas: z.number().int().optional(),
    origem: textoDaConsulta,
    destino: textoDaConsulta,
    saida: textoDaConsulta,
    meio: textoDaConsulta,
  }),
  valor: unidades.optional(),
  reservaId: z.string().optional(),
});

const esquemaDoEvento = z.union([
  z.object({ texto: z.string() }),
  z.object({ etapa: esquemaDaEtapa }),
  z.object({
    fim: z.object({
      erro: z
        .object({ tipo: z.literal('agente'), motivo: z.string(), mensagem: z.string() })
        .nullable(),
      resumo: esquemaDoResumo.nullable(),
      oferta: esquemaDaOferta.optional(),
    }),
  }),
]);

export type EtapaDoAgente = z.infer<typeof esquemaDaEtapa>;

export interface ProgressoDaResposta {
  readonly texto: string;
  readonly etapas: readonly EtapaDoAgente[];
}

export type ReceberProgresso = (progresso: ProgressoDaResposta) => void;

export type Oferta = z.infer<typeof esquemaDaOferta>;
export type Passageiro = z.infer<typeof esquemaDoPassageiro>;
export type ReservaDePasseio = Passageiro['reservas'][number];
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
export type ResultadoDoPassageiro = { ok: true; passageiro: Passageiro } | FalhaDaApi;
export type ResultadoDaMensagem = { ok: true; resposta: RespostaDoAgente } | FalhaDaMensagem;

export interface ClienteDaApi {
  getPassageiro: () => Promise<ResultadoDoPassageiro>;
  createReserva: (tarefaId: string, ofertaId: string) => Promise<ResultadoDoPassageiro>;
  cancelReserva: (reservaId: string) => Promise<ResultadoDoPassageiro>;
  createTarefa: (teto: string | undefined) => Promise<ResultadoDoResumo>;
  getResumo: (tarefaId: string) => Promise<ResultadoDoResumo>;
  sendMensagem: (
    tarefaId: string,
    pergunta: string,
    aoReceber?: ReceberProgresso,
  ) => Promise<ResultadoDaMensagem>;
}

interface FalhaHttp {
  ok: false;
  motivo: 'rede' | 'prazo';
}
type RespostaHttp = { ok: true; status: number; corpo: unknown } | FalhaHttp;
type RespostaAberta = { ok: true; resposta: Response } | FalhaHttp;

function classifyErroDeRede(erro: unknown): FalhaHttp {
  const prazo = erro instanceof DOMException && erro.name === 'TimeoutError';
  return { ok: false, motivo: prazo ? 'prazo' : 'rede' };
}

async function openPedido(
  enviar: FetchHttp,
  url: string,
  opcoes: {
    metodo: 'GET' | 'POST';
    token: string;
    corpo?: unknown;
    prazoMs: number;
    aceita?: string;
  },
): Promise<RespostaAberta> {
  const cabecalhos: Record<string, string> = {
    Authorization: `Bearer ${opcoes.token}`,
  };
  if (opcoes.aceita !== undefined) {
    cabecalhos.Accept = opcoes.aceita;
  }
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

  try {
    return { ok: true, resposta: await enviar(url, init) };
  } catch (erro) {
    return classifyErroDeRede(erro);
  }
}

async function readJson(resposta: Response): Promise<RespostaHttp> {
  let corpo: unknown;
  try {
    corpo = await resposta.json();
  } catch {
    corpo = null;
  }

  return { ok: true, status: resposta.status, corpo };
}

async function sendPedido(...argumentos: Parameters<typeof openPedido>): Promise<RespostaHttp> {
  const aberta = await openPedido(...argumentos);
  return aberta.ok ? readJson(aberta.resposta) : aberta;
}

function classifyFalha(resultado: RespostaHttp): FalhaDaApi {
  if (!resultado.ok) {
    return {
      ok: false,
      motivo: 'incerto',
      mensagem:
        resultado.motivo === 'prazo' ? 'A resposta demorou demais.' : 'A conexão com a API falhou.',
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

function sanitizeResumo(resumo: Resumo): Resumo {
  return {
    ...resumo,
    compras: resumo.compras.map((compra) => ({
      ...compra,
      rota: cleanLinha(compra.rota),
      estado: cleanLinha(compra.estado),
    })),
    avisos: resumo.avisos.map(cleanLinha),
  };
}

function readResumo(resultado: RespostaHttp, statusEsperado: number): ResultadoDoResumo {
  if (resultado.ok && resultado.status === statusEsperado) {
    const analisado = esquemaDoResumo.safeParse(resultado.corpo);
    if (analisado.success) {
      return {
        ok: true,
        resumo: sanitizeResumo(analisado.data),
      };
    }
  }
  return classifyFalha(resultado);
}

function readPassageiro(resultado: RespostaHttp, statusEsperado: number): ResultadoDoPassageiro {
  if (resultado.ok && resultado.status === statusEsperado) {
    const analisado = esquemaDoPassageiro.safeParse(resultado.corpo);
    if (analisado.success) {
      return { ok: true, passageiro: analisado.data };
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
          resumo: analisado.data.resumo === null ? null : sanitizeResumo(analisado.data.resumo),
          ...(analisado.data.oferta === undefined ? {} : { oferta: analisado.data.oferta }),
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
        resumo: analisado.data.resumo === null ? null : sanitizeResumo(analisado.data.resumo),
      };
    }
  }
  return classifyFalha(resultado);
}

function parseEvento(bloco: string): z.infer<typeof esquemaDoEvento> | null {
  if (!bloco.startsWith('data: ')) {
    return null;
  }
  try {
    const evento = esquemaDoEvento.safeParse(JSON.parse(bloco.slice('data: '.length)));
    return evento.success ? evento.data : null;
  } catch {
    return null;
  }
}

function replaceEtapa(etapas: readonly EtapaDoAgente[], nova: EtapaDoAgente): EtapaDoAgente[] {
  return etapas.some((etapa) => etapa.id === nova.id)
    ? etapas.map((etapa) => (etapa.id === nova.id ? nova : etapa))
    : [...etapas, nova];
}

async function readFluxo(
  corpo: ReadableStream<Uint8Array>,
  aoReceber: ReceberProgresso,
): Promise<ResultadoDaMensagem> {
  const leitor = corpo.getReader();
  const decodificador = new TextDecoder();
  let pendente = '';
  let texto = '';
  let textoAntesDoCartao = '';
  let etapas: readonly EtapaDoAgente[] = [];
  const desfecho: { resultado: ResultadoDaMensagem | null } = { resultado: null };

  function readBloco(bloco: string): void {
    const evento = parseEvento(bloco);
    if (evento === null) {
      return;
    }
    if ('texto' in evento) {
      texto += evento.texto;
    } else if ('etapa' in evento) {
      etapas = replaceEtapa(etapas, evento.etapa);
      if (evento.etapa.situacao === 'iniciada') {
        textoAntesDoCartao = evento.etapa.acao === 'indicacao' ? texto || textoAntesDoCartao : '';
        texto = '';
      }
    } else {
      const { erro, resumo, oferta } = evento.fim;
      const limpo = resumo === null ? null : sanitizeResumo(resumo);
      desfecho.resultado =
        erro === null
          ? {
              ok: true,
              resposta: {
                resposta: cleanTexto(texto.trim() === '' ? textoAntesDoCartao : texto),
                resumo: limpo,
                ...(oferta === undefined ? {} : { oferta }),
              },
            }
          : {
              ok: false,
              motivo: 'agente',
              mensagem: cleanLinha(erro.mensagem),
              emAndamento: erro.motivo !== 'falha_no_turno',
              resumo: limpo,
            };
      return;
    }
    aoReceber({ texto: cleanTexto(texto), etapas });
  }

  try {
    for (let parte = await leitor.read(); !parte.done; parte = await leitor.read()) {
      const blocos = (pendente + decodificador.decode(parte.value, { stream: true })).split('\n\n');
      pendente = blocos.pop() ?? '';
      blocos.forEach(readBloco);
    }
  } catch (erro) {
    return desfecho.resultado ?? classifyFalha(classifyErroDeRede(erro));
  }
  return desfecho.resultado ?? classifyFalha({ ok: false, motivo: 'rede' });
}

export function createClienteDaApi(enviar: FetchHttp, apiUrl: string, token: string): ClienteDaApi {
  return {
    getPassageiro: async () =>
      readPassageiro(
        await sendPedido(enviar, `${apiUrl}/passageiro`, {
          metodo: 'GET',
          token,
          prazoMs: PRAZO_DA_TAREFA_MS,
        }),
        200,
      ),
    createReserva: async (tarefaId, ofertaId) =>
      readPassageiro(
        await sendPedido(enviar, `${apiUrl}/tarefas/${encodeURIComponent(tarefaId)}/reservas`, {
          metodo: 'POST',
          token,
          corpo: { ofertaId },
          prazoMs: PRAZO_DA_TAREFA_MS,
        }),
        201,
      ),
    cancelReserva: async (reservaId) =>
      readPassageiro(
        await sendPedido(
          enviar,
          `${apiUrl}/passageiro/reservas/${encodeURIComponent(reservaId)}/cancelamento`,
          { metodo: 'POST', token, prazoMs: PRAZO_DA_TAREFA_MS },
        ),
        200,
      ),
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
    sendMensagem: async (tarefaId, pergunta, aoReceber = () => undefined) => {
      const aberta = await openPedido(
        enviar,
        `${apiUrl}/tarefas/${encodeURIComponent(tarefaId)}/mensagens`,
        {
          metodo: 'POST',
          token,
          corpo: { pergunta },
          prazoMs: PRAZO_DA_MENSAGEM_MS,
          aceita: 'text/event-stream',
        },
      );
      if (!aberta.ok) {
        return classifyFalha(aberta);
      }
      const { resposta } = aberta;
      const emFluxo = resposta.headers.get('Content-Type')?.startsWith('text/event-stream');
      if (resposta.status === 200 && emFluxo === true && resposta.body !== null) {
        return readFluxo(resposta.body, aoReceber);
      }
      return readMensagem(await readJson(resposta));
    },
  };
}
