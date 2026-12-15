import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { NOME_DA_TABELA } from 'buyer/src/config.js';
import { SEGUNDOS_DE_RETENCAO, getMensagemDeFalhaDoDynamo } from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import { z } from 'zod';
import { esquemaDaOferta, isFutura } from './oferta.js';
import type { Oferta } from './oferta.js';

export const SALDO_INICIAL_CENTAVOS = 100_000;
export const LIMITE_DE_RESERVAS = 50;
const TENTATIVAS = 3;

const esquemaDaReserva = esquemaDaOferta.omit({ vagas: true }).extend({
  id: z.uuid(),
  codigo: z.string(),
  totalCentavos: z.int().min(0),
  estado: z.enum(['confirmada', 'cancelada']),
  criadaEm: z.string(),
});

const esquemaDoPassageiro = z.object({
  saldoCentavos: z.int().min(0),
  reservas: z.array(esquemaDaReserva).max(LIMITE_DE_RESERVAS),
  versao: z.int().min(1),
});

export type ReservaDePasseio = z.infer<typeof esquemaDaReserva>;

export interface Passageiro {
  saldoCentavos: number;
  reservas: ReservaDePasseio[];
}

interface PassageiroGravado extends Passageiro {
  versao: number;
}

export type MotivoDaReserva =
  | 'oferta_vencida'
  | 'saldo_insuficiente'
  | 'ja_reservado'
  | 'reserva_cancelada'
  | 'reserva_inexistente'
  | 'limite_de_reservas'
  | 'conflito';

interface FalhaDeAcesso {
  ok: false;
  motivo: 'falha_de_acesso';
  erro: string;
}
export type ResultadoDoPassageiro = { ok: true; passageiro: Passageiro } | FalhaDeAcesso;
export type ResultadoDaReserva = ResultadoDoPassageiro | { ok: false; motivo: MotivoDaReserva };

type Mudanca = { passageiro: Passageiro; gravar: boolean } | { ok: false; motivo: MotivoDaReserva };

function buildChave(usuarioId: string): { pk: string; sk: string } {
  return { pk: `PASSAGEIRO#${usuarioId}`, sk: 'PASSAGEIRO' };
}

async function readPassageiro(
  dynamo: ClienteDynamo,
  usuarioId: string,
): Promise<{ ok: true; gravado: PassageiroGravado } | FalhaDeAcesso> {
  try {
    const { Item } = await dynamo.send(
      new GetCommand({
        TableName: NOME_DA_TABELA,
        Key: buildChave(usuarioId),
        ConsistentRead: true,
      }),
    );
    if (Item === undefined) {
      return {
        ok: true,
        gravado: { saldoCentavos: SALDO_INICIAL_CENTAVOS, reservas: [], versao: 0 },
      };
    }
    const lido = esquemaDoPassageiro.safeParse(Item);
    return lido.success
      ? { ok: true, gravado: lido.data }
      : { ok: false, motivo: 'falha_de_acesso', erro: 'Saldo do passageiro inconsistente.' };
  } catch (erro) {
    return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
  }
}

export async function getPassageiro(
  dynamo: ClienteDynamo,
  usuarioId: string,
): Promise<ResultadoDoPassageiro> {
  const lido = await readPassageiro(dynamo, usuarioId);
  if (!lido.ok) {
    return lido;
  }
  const { saldoCentavos, reservas } = lido.gravado;
  return { ok: true, passageiro: { saldoCentavos, reservas } };
}

async function changePassageiro(
  dynamo: ClienteDynamo,
  usuarioId: string,
  agora: Date,
  mudar: (passageiro: Passageiro) => Mudanca,
): Promise<ResultadoDaReserva> {
  for (let tentativa = 0; tentativa < TENTATIVAS; tentativa += 1) {
    const lido = await readPassageiro(dynamo, usuarioId);
    if (!lido.ok) {
      return lido;
    }
    const { versao, ...atual } = lido.gravado;
    const mudanca = mudar(atual);
    if (!('passageiro' in mudanca)) {
      return mudanca;
    }
    if (!mudanca.gravar) {
      return { ok: true, passageiro: mudanca.passageiro };
    }
    try {
      await dynamo.send(
        new PutCommand({
          TableName: NOME_DA_TABELA,
          Item: {
            ...buildChave(usuarioId),
            ...mudanca.passageiro,
            versao: versao + 1,
            expiraEm: Math.floor(agora.getTime() / 1000) + SEGUNDOS_DE_RETENCAO,
          },
          ...(versao === 0
            ? { ConditionExpression: 'attribute_not_exists(pk)' }
            : {
                ConditionExpression: 'versao = :versao',
                ExpressionAttributeValues: { ':versao': versao },
              }),
        }),
      );
      return { ok: true, passageiro: mudanca.passageiro };
    } catch (erro) {
      if (!(erro instanceof Error && erro.name === 'ConditionalCheckFailedException')) {
        return { ok: false, motivo: 'falha_de_acesso', erro: getMensagemDeFalhaDoDynamo(erro) };
      }
    }
  }
  return { ok: false, motivo: 'conflito' };
}

export async function reservePasseio(
  dynamo: ClienteDynamo,
  usuarioId: string,
  oferta: Oferta,
  agora: Date,
): Promise<ResultadoDaReserva> {
  return changePassageiro(dynamo, usuarioId, agora, (passageiro) => {
    const existente = passageiro.reservas.find(({ id }) => id === oferta.id);
    if (existente !== undefined) {
      return existente.estado === 'confirmada'
        ? { passageiro, gravar: false }
        : { ok: false, motivo: 'reserva_cancelada' };
    }
    if (!isFutura(oferta, agora)) {
      return { ok: false, motivo: 'oferta_vencida' };
    }
    const reservas = passageiro.reservas.filter((reserva) => isFutura(reserva, agora));
    const repetida = reservas.some(
      ({ estado, atracao, data, horario }) =>
        estado === 'confirmada' &&
        atracao === oferta.atracao &&
        data === oferta.data &&
        horario === oferta.horario,
    );
    if (repetida) {
      return { ok: false, motivo: 'ja_reservado' };
    }
    if (oferta.totalCentavos > passageiro.saldoCentavos) {
      return { ok: false, motivo: 'saldo_insuficiente' };
    }
    if (reservas.length >= LIMITE_DE_RESERVAS) {
      return { ok: false, motivo: 'limite_de_reservas' };
    }
    const reserva: ReservaDePasseio = {
      id: oferta.id,
      atracao: oferta.atracao,
      nome: oferta.nome,
      data: oferta.data,
      horario: oferta.horario,
      pessoas: oferta.pessoas,
      precoPorPessoaCentavos: oferta.precoPorPessoaCentavos,
      totalCentavos: oferta.totalCentavos,
      codigo: `AST-${oferta.id.slice(0, 6).toUpperCase()}`,
      estado: 'confirmada',
      criadaEm: agora.toISOString(),
    };
    return {
      passageiro: {
        saldoCentavos: passageiro.saldoCentavos - oferta.totalCentavos,
        reservas: [
          ...(passageiro.reservas.length < LIMITE_DE_RESERVAS ? passageiro.reservas : reservas),
          reserva,
        ],
      },
      gravar: true,
    };
  });
}

export async function cancelReserva(
  dynamo: ClienteDynamo,
  usuarioId: string,
  reservaId: string,
  agora: Date,
): Promise<ResultadoDaReserva> {
  return changePassageiro(dynamo, usuarioId, agora, (passageiro) => {
    const reserva = passageiro.reservas.find(({ id }) => id === reservaId);
    if (reserva === undefined) {
      return { ok: false, motivo: 'reserva_inexistente' };
    }
    if (reserva.estado === 'cancelada') {
      return { passageiro, gravar: false };
    }
    if (!isFutura(reserva, agora)) {
      return { ok: false, motivo: 'oferta_vencida' };
    }
    return {
      passageiro: {
        saldoCentavos: passageiro.saldoCentavos + reserva.totalCentavos,
        reservas: passageiro.reservas.map((item) =>
          item.id === reservaId ? { ...item, estado: 'cancelada' } : item,
        ),
      },
      gravar: true,
    };
  });
}
