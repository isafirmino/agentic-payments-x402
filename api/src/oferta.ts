import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { NOME_DA_TABELA } from 'buyer/src/config.js';
import {
  ID_DA_TAREFA,
  SEGUNDOS_DE_RETENCAO,
  getMensagemDeFalhaDoDynamo,
} from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import { z } from 'zod';

const FUSO_DO_DESTINO = '-03:00';

export const esquemaDaOferta = z.object({
  atracao: z.string().regex(/^[a-z0-9-]{1,64}$/),
  nome: z.string().min(1).max(120),
  data: z.iso.date(),
  horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  pessoas: z.int().min(1).max(999),
  vagas: z.int().min(1).max(100_000),
  precoPorPessoaCentavos: z.int().min(0).max(10_000_000),
});

export type OfertaDoAgente = z.infer<typeof esquemaDaOferta>;

export interface Oferta extends OfertaDoAgente {
  id: string;
  totalCentavos: number;
}

export type ResultadoDaOferta =
  | { ok: true; oferta: Oferta }
  | { ok: false; motivo: 'inexistente' }
  | { ok: false; motivo: 'falha_de_acesso'; erro: string };

function buildOferta(id: string, oferta: OfertaDoAgente): Oferta {
  return { ...oferta, id, totalCentavos: oferta.pessoas * oferta.precoPorPessoaCentavos };
}

function buildChaveDaOferta(tarefaId: string, id: string): { pk: string; sk: string } {
  return { pk: `TAREFA#${tarefaId}`, sk: `OFERTA#${id}` };
}

export function isFutura({ data, horario }: { data: string; horario: string }, agora: Date) {
  return new Date(`${data}T${horario}:00${FUSO_DO_DESTINO}`) > agora;
}

export async function saveOferta(
  dynamo: ClienteDynamo,
  tarefaId: string,
  recebida: OfertaDoAgente,
  agora: Date,
): Promise<ResultadoDaOferta> {
  const id = randomUUID();
  try {
    await dynamo.send(
      new PutCommand({
        TableName: NOME_DA_TABELA,
        Item: {
          ...recebida,
          ...buildChaveDaOferta(tarefaId, id),
          expiraEm: Math.floor(agora.getTime() / 1000) + SEGUNDOS_DE_RETENCAO,
        },
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
  } catch (erro) {
    return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
  }
  return { ok: true, oferta: buildOferta(id, recebida) };
}

export async function getOferta(
  dynamo: ClienteDynamo,
  tarefaId: string,
  id: string,
): Promise<ResultadoDaOferta> {
  if (!ID_DA_TAREFA.test(id)) {
    return { ok: false, motivo: 'inexistente' };
  }
  try {
    const { Item } = await dynamo.send(
      new GetCommand({
        TableName: NOME_DA_TABELA,
        Key: buildChaveDaOferta(tarefaId, id),
        ConsistentRead: true,
      }),
    );
    const lida = esquemaDaOferta.safeParse(Item);
    return lida.success
      ? { ok: true, oferta: buildOferta(id, lida.data) }
      : { ok: false, motivo: 'inexistente' };
  } catch (erro) {
    return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
  }
}
