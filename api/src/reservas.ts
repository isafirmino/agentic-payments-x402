import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import type { Ambiente } from './ambiente.js';
import { readCorpo } from './corpo.js';
import { respondErro, respondPedidoInvalido, respondTabelaIndisponivel } from './erro.js';
import { getOferta } from './oferta.js';
import { cancelReserva, reservePasseio } from './passageiro.js';
import type { MotivoDaReserva, ResultadoDaReserva } from './passageiro.js';

const esquemaDoPedido = z.strictObject({ ofertaId: z.string() });

const RECUSAS: Record<MotivoDaReserva, { status: ContentfulStatusCode; mensagem: string }> = {
  oferta_vencida: { status: 409, mensagem: 'O horário deste passeio já passou.' },
  saldo_insuficiente: {
    status: 409,
    mensagem: 'Seu saldo não cobre este passeio. Nada foi reservado.',
  },
  ja_reservado: {
    status: 409,
    mensagem:
      'Você já tem reserva neste passeio e horário. Para mudar o grupo, cancele a reserva atual.',
  },
  reserva_cancelada: {
    status: 409,
    mensagem: 'Esta reserva foi cancelada. Peça uma nova recomendação ao assistente.',
  },
  reserva_inexistente: { status: 404, mensagem: 'Reserva inexistente.' },
  limite_de_reservas: { status: 409, mensagem: 'Você atingiu o limite de reservas.' },
  conflito: {
    status: 409,
    mensagem: 'Seu saldo mudou enquanto a reserva era feita. Tente de novo.',
  },
};

function respondReserva(
  c: Context<Ambiente>,
  resultado: ResultadoDaReserva,
  status: 200 | 201,
): Response {
  if (resultado.ok) {
    return c.json(resultado.passageiro, status);
  }
  if (resultado.motivo === 'falha_de_acesso') {
    return respondTabelaIndisponivel(c, resultado.erro);
  }
  const recusa = RECUSAS[resultado.motivo];
  return respondErro(c, recusa.status, {
    tipo: 'reserva',
    motivo: resultado.motivo,
    mensagem: recusa.mensagem,
  });
}

export async function createReserva(
  c: Context<Ambiente>,
  dynamo: ClienteDynamo,
  agora: Date,
): Promise<Response> {
  const leitura = await readCorpo(c);
  if (!leitura.ok) {
    return respondPedidoInvalido(c, 400, 'json', 'O corpo não é um JSON válido.');
  }
  const pedido = esquemaDoPedido.safeParse(leitura.corpo);
  if (!pedido.success) {
    return respondPedidoInvalido(c, 400, 'esquema', 'O pedido aceita só o campo ofertaId.');
  }
  const resultado = await getOferta(dynamo, c.get('tarefa').id, pedido.data.ofertaId);
  if (!resultado.ok) {
    return resultado.motivo === 'falha_de_acesso'
      ? respondTabelaIndisponivel(c, resultado.erro)
      : respondErro(c, 404, {
          tipo: 'reserva',
          motivo: 'oferta_inexistente',
          mensagem: 'Oferta inexistente. Peça uma nova recomendação ao assistente.',
        });
  }
  return respondReserva(
    c,
    await reservePasseio(dynamo, c.get('usuarioId'), resultado.oferta, agora),
    201,
  );
}

export async function cancelReservaDoUsuario(
  c: Context<Ambiente>,
  dynamo: ClienteDynamo,
  agora: Date,
): Promise<Response> {
  return respondReserva(
    c,
    await cancelReserva(dynamo, c.get('usuarioId'), c.req.param('id') ?? '', agora),
    200,
  );
}
