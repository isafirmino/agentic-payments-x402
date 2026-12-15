import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { ConsultaBlockchain } from './blockchain.js';
import { createClientePagador } from './cliente.js';
import type { CompraConcluida } from './cliente.js';
import { reconcileReservas } from './conferencia.js';
import { getMensagemDaFalha, readDado, sanitizeTexto } from './evidencia.js';
import type { Carteira } from './kms.js';
import { ROTAS_PAGAS } from './precos.js';
import type { IdOferta } from './precos.js';
import { FalhaDoOrcamentoError, OrcamentoRecusadoError, listReservas } from './reserva.js';
import { AssinaturaRecusadaError, FalhaDaCarteiraError } from './signer.js';
import type { ClienteKmsAssinatura } from './signer.js';
import { ID_DA_TAREFA, getTarefa } from './tarefa.js';
import type { ClienteDynamo, Tarefa } from './tarefa.js';
import { OfertaRecusadaError } from './validate-oferta.js';

export const HOST_DO_SERVICO = '127.0.0.1';
export const PORTA_PADRAO = 3001;
export const TAMANHO_MAXIMO_DO_CORPO = 8 * 1024;
export const TAMANHO_MAXIMO_DO_DADO = 64 * 1024;
export const TAMANHO_MAXIMO_DA_MENSAGEM_DO_SELLER = 200;
export const TEMPO_MAXIMO_DA_COMPRA_MS = 60_000;
export const MENSAGEM_DA_CONSULTA_RECUSADA =
  'O seller recusou os parâmetros da consulta; o motivo dele está em mensagemDoSeller.';

const CAMINHO_DA_TAREFA = /^\/tarefas\/([^/]+)$/;
const CAMINHO_DAS_COMPRAS = /^\/tarefas\/([^/]+)\/compras$/;
const NOME_DE_PARAMETRO = /^[a-z][a-zA-Z0-9-]{0,31}$/;

const TIPOS_DE_ERRO = [
  'pedido_invalido',
  'orcamento',
  'consulta_recusada',
  'oferta_recusada',
  'fornecedor',
  'indisponivel',
] as const;

export type TipoDeErro = (typeof TIPOS_DE_ERRO)[number];

export interface Acesso {
  kms: ClienteKmsAssinatura;
  dynamo: ClienteDynamo;
}

export type ResultadoAcesso = { ok: true; acesso: Acesso } | { ok: false; erro: string };

export interface EventoDoServico {
  evento: 'compra' | 'tarefa' | 'recusa' | 'falha';
  status: number;
  tarefaId?: string;
  rota?: IdOferta;
  estado?: string;
  tipo?: TipoDeErro;
  erro?: string;
}

export interface OpcoesDoServico {
  porta: number;
  sellerUrl: string;
  payTo: `0x${string}`;
  carteira: Carteira;
  consulta: ConsultaBlockchain;
  getAcesso: () => Promise<ResultadoAcesso>;
  fetch?: typeof globalThis.fetch;
  agora?: () => number;
  aoRegistrar?: (evento: EventoDoServico) => void;
  tempoMaximoDaCompraMs?: number;
  aceitarQualquerHost?: boolean;
}

const esquemaDoPedido = z.strictObject({
  rota: z.enum(['agenda', 'bilheteria', 'mobilidade']),
  consulta: z
    .record(z.string().regex(NOME_DE_PARAMETRO), z.union([z.string().max(64), z.number()]))
    .refine((consulta) => Object.keys(consulta).length <= 8),
});

type PedidoDeCompra = z.infer<typeof esquemaDoPedido>;

interface Erro {
  tipo: TipoDeErro;
  motivo: string;
  mensagem: string;
  mensagemDoSeller?: string;
}

function responderJson(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function responderErro(status: number, erro: Erro, extra: Record<string, unknown> = {}): Response {
  return responderJson(status, { erro, ...extra });
}

function recusarPedido(motivo: string, mensagem: string, status = 400): Response {
  return responderErro(status, { tipo: 'pedido_invalido', motivo, mensagem });
}

function getHostsAceitos(porta: number): Set<string> {
  return new Set([`127.0.0.1:${String(porta)}`, `localhost:${String(porta)}`]);
}

function checkOrigemDoPedido(
  pedido: Request,
  hostsAceitos: Set<string> | undefined,
): Response | undefined {
  const doNavegador = [...pedido.headers.keys()].some(
    (nome) => nome === 'origin' || nome === 'sec-fetch-site',
  );
  if (doNavegador) {
    return recusarPedido('origem', 'O serviço não aceita pedidos de navegador.', 403);
  }
  if (hostsAceitos !== undefined && !hostsAceitos.has(pedido.headers.get('host') ?? '')) {
    return recusarPedido('host', 'Host não aceito pelo serviço local.', 403);
  }
  return undefined;
}

async function readPedidoDeCompra(pedido: Request): Promise<PedidoDeCompra | Response> {
  const tipo = (pedido.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (tipo !== 'application/json') {
    return recusarPedido('content_type', 'O corpo precisa ser application/json.', 415);
  }
  const texto = await pedido.text();
  if (Buffer.byteLength(texto) > TAMANHO_MAXIMO_DO_CORPO) {
    return recusarPedido('tamanho', 'O corpo passou do limite de 8 KB.', 413);
  }
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    return recusarPedido('json', 'O corpo não é um JSON válido.');
  }
  const resultado = esquemaDoPedido.safeParse(json);
  if (!resultado.success) {
    return recusarPedido(
      'esquema',
      'O pedido precisa de rota (agenda, bilheteria ou mobilidade) e consulta com até 8 parâmetros curtos.',
    );
  }
  return resultado.data;
}

export function buildUrlDaCompra(sellerUrl: string, pedido: PedidoDeCompra): URL {
  const url = new URL(ROTAS_PAGAS[pedido.rota].caminho, sellerUrl);
  for (const [nome, valor] of Object.entries(pedido.consulta)) {
    url.searchParams.set(nome, String(valor));
  }
  return url;
}

async function readSaldoDisponivel(
  dynamo: ClienteDynamo,
  tarefaId: string,
): Promise<Record<string, string>> {
  const tarefa = await getTarefa(dynamo, tarefaId);
  return tarefa.ok ? { saldoDisponivel: String(tarefa.tarefa.disponivel) } : {};
}

async function readMensagemDoSeller(resposta: Response): Promise<string | undefined> {
  try {
    const corpo: unknown = JSON.parse(await readDado(resposta));
    const mensagem = z.object({ erro: z.object({ mensagem: z.string() }) }).safeParse(corpo);
    if (mensagem.success) {
      return sanitizeTexto(mensagem.data.erro.mensagem).slice(
        0,
        TAMANHO_MAXIMO_DA_MENSAGEM_DO_SELLER,
      );
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function readDadoJson(resposta: Response): Promise<unknown> {
  let texto: string;
  try {
    texto = await readDado(resposta);
  } catch {
    return undefined;
  }
  if (Buffer.byteLength(texto) > TAMANHO_MAXIMO_DO_DADO) {
    return undefined;
  }
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

function describeCompra(compra: CompraConcluida): Record<string, string> {
  return {
    reservaId: compra.reservaId,
    estado: compra.estado,
    valor: String(compra.valor),
    ...(compra.hash === undefined ? {} : { hash: compra.hash }),
  };
}

function describeTarefa(tarefa: Tarefa): Record<string, string> {
  return {
    tarefaId: tarefa.id,
    teto: String(tarefa.teto),
    disponivel: String(tarefa.disponivel),
    reservado: String(tarefa.reservado),
    gastoConfirmado: String(tarefa.gastoConfirmado),
  };
}

function respondIndisponivel(mensagem: string): Response {
  return responderErro(503, { tipo: 'indisponivel', motivo: 'acesso', mensagem });
}

async function handleCompra(
  opcoes: OpcoesDoServico,
  tarefaId: string,
  pedido: PedidoDeCompra,
): Promise<Response> {
  const acesso = await opcoes.getAcesso();
  if (!acesso.ok) {
    return respondIndisponivel(acesso.erro);
  }
  const { kms, dynamo } = acesso.acesso;
  let compra: CompraConcluida | undefined;
  const fetchPagador = createClientePagador({
    kms,
    carteira: opcoes.carteira,
    payTo: opcoes.payTo,
    sellerUrl: opcoes.sellerUrl,
    orcamento: { dynamo, tarefaId, consulta: opcoes.consulta },
    aoConcluirCompra: (concluida) => {
      compra = concluida;
    },
    ...(opcoes.fetch === undefined ? {} : { fetch: opcoes.fetch }),
    ...(opcoes.agora === undefined ? {} : { agora: opcoes.agora }),
  });
  let resposta: Response;
  try {
    resposta = await fetchPagador(buildUrlDaCompra(opcoes.sellerUrl, pedido), {
      signal: AbortSignal.timeout(opcoes.tempoMaximoDaCompraMs ?? TEMPO_MAXIMO_DA_COMPRA_MS),
    });
  } catch (erro) {
    return respondFalhaDaCompra(dynamo, tarefaId, erro, compra);
  }
  const comprada = compra;
  if (comprada === undefined) {
    if (resposta.status === 400 || resposta.status === 422) {
      const mensagemDoSeller = await readMensagemDoSeller(resposta);
      return responderErro(422, {
        tipo: 'consulta_recusada',
        motivo: 'parametros',
        mensagem: MENSAGEM_DA_CONSULTA_RECUSADA,
        ...(mensagemDoSeller === undefined ? {} : { mensagemDoSeller }),
      });
    }
    return responderErro(502, {
      tipo: 'fornecedor',
      motivo: 'sem_pagamento',
      mensagem: `O seller respondeu ${String(resposta.status)} sem concluir uma compra.`,
    });
  }
  const dado = resposta.ok ? await readDadoJson(resposta) : undefined;
  const saldo = await readSaldoDisponivel(dynamo, tarefaId);
  if (dado === undefined) {
    return responderErro(
      502,
      {
        tipo: 'fornecedor',
        motivo: 'sem_dado',
        mensagem: `O seller respondeu ${String(resposta.status)} depois do pagamento, sem um dado utilizável.`,
      },
      { compra: describeCompra(comprada), ...saldo },
    );
  }
  return responderJson(200, { ...describeCompra(comprada), ...saldo, dado });
}

async function respondFalhaDaCompra(
  dynamo: ClienteDynamo,
  tarefaId: string,
  erro: unknown,
  compra: CompraConcluida | undefined,
): Promise<Response> {
  const mensagem = getMensagemDaFalha(erro);
  if (erro instanceof OrcamentoRecusadoError) {
    const inexistente = erro.motivo === 'tarefa_inexistente';
    const saldo = inexistente ? {} : await readSaldoDisponivel(dynamo, tarefaId);
    return responderErro(
      inexistente ? 404 : 409,
      { tipo: 'orcamento', motivo: erro.motivo, mensagem },
      saldo,
    );
  }
  if (erro instanceof FalhaDoOrcamentoError) {
    return responderErro(503, { tipo: 'indisponivel', motivo: erro.motivo, mensagem });
  }
  if (erro instanceof FalhaDaCarteiraError) {
    return responderErro(503, { tipo: 'indisponivel', motivo: 'carteira', mensagem });
  }
  if (erro instanceof OfertaRecusadaError || erro instanceof AssinaturaRecusadaError) {
    return responderErro(502, { tipo: 'oferta_recusada', motivo: erro.recusa.motivo, mensagem });
  }
  const extra = compra === undefined ? {} : { compra: describeCompra(compra) };
  return responderErro(502, { tipo: 'fornecedor', motivo: 'falha', mensagem }, extra);
}

async function handleTarefa(opcoes: OpcoesDoServico, tarefaId: string): Promise<Response> {
  const acesso = await opcoes.getAcesso();
  if (!acesso.ok) {
    return respondIndisponivel(acesso.erro);
  }
  const { dynamo } = acesso.acesso;
  const tarefa = await getTarefa(dynamo, tarefaId);
  if (!tarefa.ok) {
    return tarefa.motivo === 'tarefa_inexistente'
      ? responderErro(404, { tipo: 'orcamento', motivo: tarefa.motivo, mensagem: tarefa.erro })
      : respondIndisponivel(tarefa.erro);
  }
  const avisos: string[] = [];
  const conferencia = await reconcileReservas({
    dynamo,
    consulta: opcoes.consulta,
    carteira: opcoes.carteira.endereco,
    tarefaId,
    buscarHashes: false,
    ...(opcoes.agora === undefined ? {} : { agora: new Date(opcoes.agora() * 1000) }),
  });
  if (conferencia.ok) {
    avisos.push(...conferencia.resumo.avisos);
  } else {
    avisos.push(`Conferência na blockchain não concluída: ${conferencia.erro}`);
  }
  const depois = await getTarefa(dynamo, tarefaId);
  const listagem = await listReservas(dynamo, tarefaId);
  if (!depois.ok) {
    return respondIndisponivel(depois.erro);
  }
  if (!listagem.ok) {
    return respondIndisponivel(listagem.erro);
  }
  const compras = listagem.reservas
    .toSorted((a, b) => a.criadaEm.localeCompare(b.criadaEm))
    .map((reserva) => ({
      reservaId: reserva.id,
      rota: reserva.rota,
      valor: String(reserva.valor),
      estado: reserva.estado,
      criadaEm: reserva.criadaEm,
      ...(reserva.hash === undefined ? {} : { hash: reserva.hash }),
    }));
  return responderJson(200, { ...describeTarefa(depois.tarefa), compras, avisos });
}

function registrar(opcoes: OpcoesDoServico, evento: EventoDoServico): void {
  opcoes.aoRegistrar?.(evento);
}

async function readEstado(resposta: Response): Promise<{ estado?: string; tipo?: TipoDeErro }> {
  const corpo = z
    .object({
      estado: z.string().optional(),
      erro: z.object({ tipo: z.enum(TIPOS_DE_ERRO) }).optional(),
    })
    .safeParse(await resposta.clone().json());
  if (!corpo.success) {
    return {};
  }
  return {
    ...(corpo.data.estado === undefined ? {} : { estado: corpo.data.estado }),
    ...(corpo.data.erro === undefined ? {} : { tipo: corpo.data.erro.tipo }),
  };
}

export function createServico(opcoes: OpcoesDoServico): (pedido: Request) => Promise<Response> {
  const hostsAceitos = opcoes.aceitarQualquerHost ? undefined : getHostsAceitos(opcoes.porta);
  return async (pedido) => {
    const recusa = checkOrigemDoPedido(pedido, hostsAceitos);
    if (recusa !== undefined) {
      registrar(opcoes, { evento: 'recusa', status: recusa.status, tipo: 'pedido_invalido' });
      return recusa;
    }
    const { pathname } = new URL(pedido.url);
    const compras = CAMINHO_DAS_COMPRAS.exec(pathname);
    const tarefa = CAMINHO_DA_TAREFA.exec(pathname);
    const tarefaId = compras?.[1] ?? tarefa?.[1];
    if (tarefaId === undefined) {
      return recusarPedido('caminho', 'Caminho fora do contrato do serviço.', 404);
    }
    const metodoEsperado = compras === null ? 'GET' : 'POST';
    if (pedido.method !== metodoEsperado) {
      return new Response(null, { status: 405, headers: { Allow: metodoEsperado } });
    }
    if (!ID_DA_TAREFA.test(tarefaId)) {
      return recusarPedido('tarefa', 'O id da tarefa precisa ser um UUID.');
    }
    if (compras === null) {
      const resposta = await handleTarefa(opcoes, tarefaId);
      registrar(opcoes, { evento: 'tarefa', status: resposta.status, tarefaId });
      return resposta;
    }
    const corpo = await readPedidoDeCompra(pedido);
    if (corpo instanceof Response) {
      registrar(opcoes, {
        evento: 'recusa',
        status: corpo.status,
        tarefaId,
        tipo: 'pedido_invalido',
      });
      return corpo;
    }
    const resposta = await handleCompra(opcoes, tarefaId, corpo);
    registrar(opcoes, {
      evento: 'compra',
      status: resposta.status,
      tarefaId,
      rota: corpo.rota,
      ...(await readEstado(resposta)),
    });
    return resposta;
  };
}

async function readCorpoLimitado(mensagem: IncomingMessage): Promise<Buffer | undefined> {
  const partes: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of mensagem) {
    const buffer = parte as Buffer;
    tamanho += buffer.length;
    if (tamanho > TAMANHO_MAXIMO_DO_CORPO) {
      return undefined;
    }
    partes.push(buffer);
  }
  return Buffer.concat(partes);
}

async function writeResposta(saida: ServerResponse, resposta: Response): Promise<void> {
  saida.writeHead(resposta.status, Object.fromEntries(resposta.headers));
  saida.end(Buffer.from(await resposta.arrayBuffer()));
}

export function createServidor(
  servico: (pedido: Request) => Promise<Response>,
  aoRegistrar?: (evento: EventoDoServico) => void,
): Server {
  return createServer((entrada, saida) => {
    void (async () => {
      const corpo = await readCorpoLimitado(entrada);
      if (corpo === undefined) {
        await writeResposta(
          saida,
          recusarPedido('tamanho', 'O corpo passou do limite de 8 KB.', 413),
        );
        return;
      }
      const cabecalhos = new Headers();
      for (const [nome, valor] of Object.entries(entrada.headers)) {
        if (typeof valor === 'string') {
          cabecalhos.set(nome, valor);
        }
      }
      const temCorpo = entrada.method !== 'GET' && entrada.method !== 'HEAD';
      const pedido = new Request(`http://${HOST_DO_SERVICO}${entrada.url ?? '/'}`, {
        method: entrada.method ?? 'GET',
        headers: cabecalhos,
        ...(temCorpo ? { body: corpo } : {}),
      });
      await writeResposta(saida, await servico(pedido));
    })().catch((erro: unknown) => {
      aoRegistrar?.({
        evento: 'falha',
        status: 500,
        erro: erro instanceof Error ? sanitizeTexto(erro.name).slice(0, 60) : 'desconhecida',
      });
      if (!saida.headersSent) {
        saida.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      saida.end(
        JSON.stringify({
          erro: { tipo: 'indisponivel', motivo: 'interno', mensagem: 'Falha interna do serviço.' },
        }),
      );
    });
  });
}

export type ResultadoPorta = { ok: true; porta: number } | { ok: false; erro: string };

export function parsePorta(valor: string | undefined): ResultadoPorta {
  if (valor === undefined || valor === '') {
    return { ok: true, porta: PORTA_PADRAO };
  }
  const porta = Number(valor);
  if (!/^\d{1,5}$/.test(valor) || porta < 1 || porta > 65_535) {
    return { ok: false, erro: 'BUYER_PORT precisa ser um inteiro entre 1 e 65535.' };
  }
  return { ok: true, porta };
}
