import { randomUUID } from 'node:crypto';
import { TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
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

const MENSAGENS: Record<'compras_desativadas' | 'saldo_insuficiente', string> = {
  compras_desativadas: 'Compras desativadas nesta tarefa: o teto é zero.',
  saldo_insuficiente: 'Saldo insuficiente na tarefa para esta compra.',
};
const MENSAGEM_DE_CONFLITO =
  'Outra operação na mesma tarefa estava em andamento; tente a compra de novo.';
const MENSAGEM_SEM_PENDENCIA = 'A reserva já não estava pendente; nada foi devolvido.';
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

function buildTransacaoDeLiberacao(reserva: Reserva): TransactWriteCommand {
  const unidades = Number(reserva.valor);
  return new TransactWriteCommand({
    TransactItems: [
      {
        Update: {
          TableName: NOME_DA_TABELA,
          Key: buildChaveDaTarefa(reserva.tarefaId),
          UpdateExpression: 'SET disponivel = disponivel + :valor, reservado = reservado - :valor',
          ConditionExpression: 'attribute_exists(pk) AND reservado >= :valor',
          ExpressionAttributeValues: { ':valor': unidades },
        },
      },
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
  });
}

export async function releaseReserva(
  dynamo: ClienteDynamo,
  reserva: Reserva,
): Promise<ResultadoOperacao> {
  const comando = buildTransacaoDeLiberacao(reserva);
  for (let tentativa = 0; tentativa < TENTATIVAS_EM_CONFLITO; tentativa += 1) {
    try {
      await dynamo.send(comando);
      return { ok: true };
    } catch (erro) {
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
