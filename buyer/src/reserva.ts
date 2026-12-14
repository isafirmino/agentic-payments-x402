import { randomUUID } from 'node:crypto';
import { QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { QueryCommandOutput } from '@aws-sdk/lib-dynamodb';
import { NOME_DA_TABELA } from './config.js';
import type { IdOferta } from './precos.js';
import {
  SEGUNDOS_DE_RETENCAO,
  buildChaveDaTarefa,
  getMensagemDeFalhaDoDynamo,
  getTarefa,
} from './tarefa.js';
import type { ClienteDynamo, MotivoDaTarefa } from './tarefa.js';

export type MotivoDoOrcamento =
  'compras_desativadas' | 'saldo_insuficiente' | 'tarefa_inexistente' | 'tarefa_inconsistente';

export type MotivoDaFalhaDoOrcamento = 'falha_de_acesso' | 'conflito' | 'reserva_nao_pendente';

export interface Reserva {
  tarefaId: string;
  id: string;
  rota: IdOferta;
  valor: bigint;
}

export interface RecusaDoOrcamento {
  ok: false;
  motivo: MotivoDoOrcamento | MotivoDaFalhaDoOrcamento;
  erro: string;
}

export type ResultadoReserva = { ok: true; reserva: Reserva } | RecusaDoOrcamento;

export type ResultadoOperacao =
  { ok: true } | { ok: false; motivo: MotivoDaFalhaDoOrcamento; erro: string };

export interface PedidoDeReserva {
  tarefaId: string;
  rota: IdOferta;
  valor: bigint;
  agora?: Date;
}

export interface AutorizacaoAssinada {
  nonce: `0x${string}`;
  validBefore: bigint;
}

export const TENTATIVAS_EM_CONFLITO = 3;
export const FOLGA_APOS_VENCIMENTO_SEGUNDOS = 60;
export const IDADE_DE_ABANDONO_MS = 10 * 60 * 1000;

const MENSAGENS: Record<'compras_desativadas' | 'saldo_insuficiente', string> = {
  compras_desativadas: 'Compras desativadas nesta tarefa: o teto é zero.',
  saldo_insuficiente: 'Saldo insuficiente na tarefa para esta compra.',
};
const MENSAGEM_DE_CONFLITO =
  'Outra operação na mesma tarefa estava em andamento; tente a compra de novo.';
const MENSAGEM_SEM_PENDENCIA = 'A reserva já não estava no estado esperado; nada foi alterado.';
const MOTIVOS_DE_RECUSA = new Set<string>([
  'compras_desativadas',
  'saldo_insuficiente',
  'tarefa_inexistente',
  'tarefa_inconsistente',
]);

export class OrcamentoRecusadoError extends Error {
  readonly motivo: MotivoDoOrcamento;

  constructor(motivo: MotivoDoOrcamento, mensagem: string) {
    super(mensagem);
    this.name = 'OrcamentoRecusadoError';
    this.motivo = motivo;
  }
}

export class FalhaDoOrcamentoError extends Error {
  readonly motivo: MotivoDaFalhaDoOrcamento;

  constructor(motivo: MotivoDaFalhaDoOrcamento, mensagem: string) {
    super(mensagem);
    this.name = 'FalhaDoOrcamentoError';
    this.motivo = motivo;
  }
}

export function isRecusaDoOrcamento(
  motivo: MotivoDoOrcamento | MotivoDaFalhaDoOrcamento,
): motivo is MotivoDoOrcamento {
  return MOTIVOS_DE_RECUSA.has(motivo);
}

export function buildChaveDaReserva(tarefaId: string, id: string): { pk: string; sk: string } {
  return { pk: `TAREFA#${tarefaId}`, sk: `RESERVA#${id}` };
}

export function getCodigosDoCancelamento(erro: unknown): string[] | undefined {
  if (!(erro instanceof Error) || erro.name !== 'TransactionCanceledException') {
    return undefined;
  }
  const motivos = (erro as { CancellationReasons?: { Code?: string }[] }).CancellationReasons;
  return (motivos ?? []).map((motivo) => motivo.Code ?? 'None');
}

function isConcorrencia(codigos: string[]): boolean {
  return codigos.some((codigo) => codigo === 'TransactionConflict' || codigo === 'ThrottlingError');
}

function esperar(tentativa: number): Promise<void> {
  const base = 25 * 2 ** tentativa;
  return new Promise((pronto) => setTimeout(pronto, base + Math.floor(Math.random() * base)));
}

function getMotivoDaTarefa(motivo: MotivoDaTarefa): MotivoDoOrcamento | 'falha_de_acesso' {
  return motivo === 'dados_invalidos' ? 'tarefa_inexistente' : motivo;
}

async function classifyRecusa(
  dynamo: ClienteDynamo,
  tarefaId: string,
  valor: bigint,
): Promise<RecusaDoOrcamento | undefined> {
  const lida = await getTarefa(dynamo, tarefaId);
  if (!lida.ok) {
    return { ok: false, motivo: getMotivoDaTarefa(lida.motivo), erro: lida.erro };
  }
  if (lida.tarefa.teto === 0n) {
    return { ok: false, motivo: 'compras_desativadas', erro: MENSAGENS.compras_desativadas };
  }
  if (lida.tarefa.disponivel < valor) {
    return { ok: false, motivo: 'saldo_insuficiente', erro: MENSAGENS.saldo_insuficiente };
  }
  return undefined;
}

function buildTransacaoDeReserva(
  { tarefaId, rota, valor }: PedidoDeReserva,
  id: string,
  agora: Date,
): TransactWriteCommand {
  const unidades = Number(valor);
  return new TransactWriteCommand({
    TransactItems: [
      {
        Update: {
          TableName: NOME_DA_TABELA,
          Key: buildChaveDaTarefa(tarefaId),
          UpdateExpression: 'SET disponivel = disponivel - :valor, reservado = reservado + :valor',
          ConditionExpression: 'attribute_exists(pk) AND disponivel >= :valor',
          ExpressionAttributeValues: { ':valor': unidades },
        },
      },
      {
        Update: {
          TableName: NOME_DA_TABELA,
          Key: buildChaveDaReserva(tarefaId, id),
          UpdateExpression:
            'SET rota = :rota, valor = :valor, estado = :pendente, criadaEm = :criadaEm, expiraEm = :expiraEm',
          ConditionExpression: 'attribute_not_exists(pk)',
          ExpressionAttributeValues: {
            ':rota': rota,
            ':valor': unidades,
            ':pendente': 'pendente',
            ':criadaEm': agora.toISOString(),
            ':expiraEm': Math.floor(agora.getTime() / 1000) + SEGUNDOS_DE_RETENCAO,
          },
        },
      },
    ],
  });
}

export async function createReserva(
  dynamo: ClienteDynamo,
  pedido: PedidoDeReserva,
): Promise<ResultadoReserva> {
  const { tarefaId, rota, valor, agora = new Date() } = pedido;
  if (valor <= 0n) {
    return { ok: false, motivo: 'saldo_insuficiente', erro: MENSAGENS.saldo_insuficiente };
  }
  const antes = await classifyRecusa(dynamo, tarefaId, valor);
  if (antes !== undefined) {
    return antes;
  }
  const id = randomUUID();
  const comando = buildTransacaoDeReserva(pedido, id, agora);
  for (let tentativa = 0; tentativa < TENTATIVAS_EM_CONFLITO; tentativa += 1) {
    try {
      await dynamo.send(comando);
      return { ok: true, reserva: { tarefaId, id, rota, valor } };
    } catch (erro) {
      const codigos = getCodigosDoCancelamento(erro);
      if (codigos === undefined) {
        return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
      }
      const recusa = await classifyRecusa(dynamo, tarefaId, valor);
      if (recusa !== undefined) {
        return recusa;
      }
      await esperar(tentativa);
    }
  }
  return { ok: false, motivo: 'conflito', erro: MENSAGEM_DE_CONFLITO };
}

export async function registerAutorizacao(
  dynamo: ClienteDynamo,
  reserva: Reserva,
  { nonce, validBefore }: AutorizacaoAssinada,
): Promise<ResultadoOperacao> {
  try {
    await dynamo.send(
      new UpdateCommand({
        TableName: NOME_DA_TABELA,
        Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
        UpdateExpression: 'SET nonce = :nonce, validBefore = :validBefore',
        ConditionExpression:
          'attribute_exists(pk) AND estado = :pendente AND attribute_not_exists(nonce)',
        ExpressionAttributeValues: {
          ':nonce': nonce,
          ':validBefore': Number(validBefore),
          ':pendente': 'pendente',
        },
      }),
    );
  } catch (erro) {
    return erro instanceof Error && erro.name === 'ConditionalCheckFailedException'
      ? {
          ok: false,
          motivo: 'reserva_nao_pendente',
          erro: 'A reserva não está mais pendente; a compra não será assinada.',
        }
      : { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
  }
  return { ok: true };
}

export interface ReservaAssinada extends Reserva {
  nonce: `0x${string}`;
}

export type EstadoDaReserva = 'pendente' | 'incerta' | 'confirmada' | 'liberada';

export interface ReservaGravada extends Reserva {
  estado: EstadoDaReserva;
  criadaEm: string;
  nonce?: `0x${string}`;
  validBefore?: number;
  hash?: `0x${string}`;
}

const ESTADOS = new Set<string>(['pendente', 'incerta', 'confirmada', 'liberada']);
const ROTAS = new Set<string>(['agenda', 'bilheteria', 'mobilidade']);
const NONCE = /^0x[0-9a-f]{64}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function executeTransicao(
  dynamo: ClienteDynamo,
  comando: TransactWriteCommand | UpdateCommand,
): Promise<ResultadoOperacao> {
  for (let tentativa = 0; tentativa < TENTATIVAS_EM_CONFLITO; tentativa += 1) {
    try {
      await dynamo.send(comando as TransactWriteCommand);
      return { ok: true };
    } catch (erro) {
      if (erro instanceof Error && erro.name === 'ConditionalCheckFailedException') {
        return { ok: false, motivo: 'reserva_nao_pendente', erro: MENSAGEM_SEM_PENDENCIA };
      }
      const codigos = getCodigosDoCancelamento(erro);
      if (codigos === undefined) {
        return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
      }
      if (!isConcorrencia(codigos)) {
        return { ok: false, motivo: 'reserva_nao_pendente', erro: MENSAGEM_SEM_PENDENCIA };
      }
      await esperar(tentativa);
    }
  }
  return { ok: false, motivo: 'conflito', erro: MENSAGEM_DE_CONFLITO };
}

function buildMovimentoDaTarefa(
  tarefaId: string,
  valor: number,
  destino: 'disponivel' | 'gastoConfirmado',
): NonNullable<NonNullable<TransactWriteCommand['input']['TransactItems']>[number]> {
  return {
    Update: {
      TableName: NOME_DA_TABELA,
      Key: buildChaveDaTarefa(tarefaId),
      UpdateExpression: `SET ${destino} = ${destino} + :valor, reservado = reservado - :valor`,
      ConditionExpression: 'attribute_exists(pk) AND reservado >= :valor',
      ExpressionAttributeValues: { ':valor': valor },
    },
  };
}

export function releaseReserva(
  dynamo: ClienteDynamo,
  reserva: Reserva,
): Promise<ResultadoOperacao> {
  const unidades = Number(reserva.valor);
  return executeTransicao(
    dynamo,
    new TransactWriteCommand({
      TransactItems: [
        buildMovimentoDaTarefa(reserva.tarefaId, unidades, 'disponivel'),
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
            UpdateExpression: 'SET estado = :liberada',
            ConditionExpression: 'attribute_exists(pk) AND estado = :pendente AND valor = :valor',
            ExpressionAttributeValues: {
              ':liberada': 'liberada',
              ':pendente': 'pendente',
              ':valor': unidades,
            },
          },
        },
      ],
    }),
  );
}

export function confirmReserva(
  dynamo: ClienteDynamo,
  reserva: ReservaAssinada,
  agora: Date = new Date(),
): Promise<ResultadoOperacao> {
  const unidades = Number(reserva.valor);
  return executeTransicao(
    dynamo,
    new TransactWriteCommand({
      TransactItems: [
        buildMovimentoDaTarefa(reserva.tarefaId, unidades, 'gastoConfirmado'),
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
            UpdateExpression: 'SET estado = :confirmada, atualizadaEm = :agora',
            ConditionExpression:
              'attribute_exists(pk) AND estado IN (:pendente, :incerta) AND nonce = :nonce AND valor = :valor',
            ExpressionAttributeValues: {
              ':confirmada': 'confirmada',
              ':pendente': 'pendente',
              ':incerta': 'incerta',
              ':nonce': reserva.nonce,
              ':valor': unidades,
              ':agora': agora.toISOString(),
            },
          },
        },
      ],
    }),
  );
}

export function markReservaIncerta(
  dynamo: ClienteDynamo,
  reserva: ReservaAssinada,
  agora: Date = new Date(),
): Promise<ResultadoOperacao> {
  return executeTransicao(
    dynamo,
    new UpdateCommand({
      TableName: NOME_DA_TABELA,
      Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
      UpdateExpression: 'SET estado = :incerta, atualizadaEm = :agora',
      ConditionExpression: 'attribute_exists(pk) AND estado = :pendente AND nonce = :nonce',
      ExpressionAttributeValues: {
        ':incerta': 'incerta',
        ':pendente': 'pendente',
        ':nonce': reserva.nonce,
        ':agora': agora.toISOString(),
      },
    }),
  );
}

export function releaseReservaVencida(
  dynamo: ClienteDynamo,
  reserva: ReservaAssinada,
  agora: Date = new Date(),
): Promise<ResultadoOperacao> {
  const unidades = Number(reserva.valor);
  return executeTransicao(
    dynamo,
    new TransactWriteCommand({
      TransactItems: [
        buildMovimentoDaTarefa(reserva.tarefaId, unidades, 'disponivel'),
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
            UpdateExpression: 'SET estado = :liberada, atualizadaEm = :agora',
            ConditionExpression:
              'attribute_exists(pk) AND estado IN (:pendente, :incerta) AND nonce = :nonce AND valor = :valor AND validBefore < :vencimento',
            ExpressionAttributeValues: {
              ':liberada': 'liberada',
              ':pendente': 'pendente',
              ':incerta': 'incerta',
              ':nonce': reserva.nonce,
              ':valor': unidades,
              ':vencimento': Math.floor(agora.getTime() / 1000) - FOLGA_APOS_VENCIMENTO_SEGUNDOS,
              ':agora': agora.toISOString(),
            },
          },
        },
      ],
    }),
  );
}

export function releaseReservaAbandonada(
  dynamo: ClienteDynamo,
  reserva: Reserva,
  agora: Date = new Date(),
): Promise<ResultadoOperacao> {
  const unidades = Number(reserva.valor);
  return executeTransicao(
    dynamo,
    new TransactWriteCommand({
      TransactItems: [
        buildMovimentoDaTarefa(reserva.tarefaId, unidades, 'disponivel'),
        {
          Update: {
            TableName: NOME_DA_TABELA,
            Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
            UpdateExpression: 'SET estado = :liberada, atualizadaEm = :agora',
            ConditionExpression:
              'attribute_exists(pk) AND estado = :pendente AND attribute_not_exists(nonce) AND valor = :valor AND criadaEm < :limite',
            ExpressionAttributeValues: {
              ':liberada': 'liberada',
              ':pendente': 'pendente',
              ':valor': unidades,
              ':limite': new Date(agora.getTime() - IDADE_DE_ABANDONO_MS).toISOString(),
              ':agora': agora.toISOString(),
            },
          },
        },
      ],
    }),
  );
}

export function registerHash(
  dynamo: ClienteDynamo,
  reserva: Reserva,
  hash: `0x${string}`,
): Promise<ResultadoOperacao> {
  return executeTransicao(
    dynamo,
    new UpdateCommand({
      TableName: NOME_DA_TABELA,
      Key: buildChaveDaReserva(reserva.tarefaId, reserva.id),
      UpdateExpression: 'SET #hash = :hash',
      ConditionExpression:
        'attribute_exists(pk) AND estado = :confirmada AND attribute_not_exists(#hash)',
      ExpressionAttributeNames: { '#hash': 'hash' },
      ExpressionAttributeValues: { ':hash': hash, ':confirmada': 'confirmada' },
    }),
  );
}

export function readReserva(
  tarefaId: string,
  item: Record<string, unknown>,
): ReservaGravada | undefined {
  const { sk, rota, valor, estado, criadaEm, nonce, validBefore, hash } = item;
  const id = typeof sk === 'string' ? sk.replace(/^RESERVA#/, '') : '';
  if (
    !ID.test(id) ||
    typeof rota !== 'string' ||
    !ROTAS.has(rota) ||
    typeof valor !== 'number' ||
    !Number.isSafeInteger(valor) ||
    valor <= 0 ||
    typeof estado !== 'string' ||
    !ESTADOS.has(estado) ||
    typeof criadaEm !== 'string' ||
    (nonce !== undefined && (typeof nonce !== 'string' || !NONCE.test(nonce))) ||
    (validBefore !== undefined &&
      (typeof validBefore !== 'number' || !Number.isSafeInteger(validBefore))) ||
    (hash !== undefined && (typeof hash !== 'string' || !NONCE.test(hash)))
  ) {
    return undefined;
  }
  return {
    tarefaId,
    id,
    rota: rota as IdOferta,
    valor: BigInt(valor),
    estado: estado as EstadoDaReserva,
    criadaEm,
    ...(nonce === undefined ? {} : { nonce: nonce as `0x${string}` }),
    ...(validBefore === undefined ? {} : { validBefore }),
    ...(hash === undefined ? {} : { hash: hash as `0x${string}` }),
  };
}

export type ResultadoListagem =
  { ok: true; reservas: ReservaGravada[]; ilegiveis: number } | { ok: false; erro: string };

export async function listReservas(
  dynamo: ClienteDynamo,
  tarefaId: string,
): Promise<ResultadoListagem> {
  const reservas: ReservaGravada[] = [];
  let ilegiveis = 0;
  let inicio: Record<string, unknown> | undefined;
  try {
    do {
      const pagina: QueryCommandOutput = await dynamo.send(
        new QueryCommand({
          TableName: NOME_DA_TABELA,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :reserva)',
          ExpressionAttributeValues: { ':pk': `TAREFA#${tarefaId}`, ':reserva': 'RESERVA#' },
          ConsistentRead: true,
          ...(inicio === undefined ? {} : { ExclusiveStartKey: inicio }),
        }),
      );
      for (const item of pagina.Items ?? []) {
        const reserva = readReserva(tarefaId, item);
        if (reserva === undefined) {
          ilegiveis += 1;
        } else {
          reservas.push(reserva);
        }
      }
      inicio = pagina.LastEvaluatedKey;
    } while (inicio !== undefined);
  } catch (erro) {
    return { ok: false, erro: getMensagemDeFalhaDoDynamo(erro) };
  }
  return { ok: true, reservas, ilegiveis };
}
