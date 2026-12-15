import { getTarefa } from 'buyer/src/tarefa.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import type { MiddlewareHandler } from 'hono';
import type { Ambiente } from './ambiente.js';
import { respondErro, respondTabelaIndisponivel, respondTarefaInexistente } from './erro.js';
import type { VerificadorDeToken } from './token.js';

export function authenticateUsuario(verificar: VerificadorDeToken): MiddlewareHandler<Ambiente> {
  return async (c, next) => {
    const resultado = await verificar(c.req.header('Authorization'));
    if (resultado.ok) {
      c.set('usuarioId', resultado.usuarioId);
      await next();
      return;
    }
    if (resultado.motivo === 'chaves_indisponiveis') {
      return respondErro(c, 503, {
        tipo: 'indisponivel',
        motivo: 'autenticacao',
        mensagem: 'Não foi possível conferir o login agora. Tente de novo em instantes.',
      });
    }
    c.header('WWW-Authenticate', 'Bearer');
    return respondErro(
      c,
      401,
      {
        tipo: 'nao_autenticado',
        motivo: 'token',
        mensagem: 'É preciso entrar com a sua conta para usar esta rota.',
      },
      resultado.motivo,
    );
  };
}

export function checkDonoDaTarefa(dynamo: ClienteDynamo): MiddlewareHandler<Ambiente> {
  return async (c, next) => {
    const resultado = await getTarefa(dynamo, c.req.param('id') ?? '');
    if (!resultado.ok) {
      return resultado.motivo === 'falha_de_acesso'
        ? respondTabelaIndisponivel(c, resultado.erro)
        : respondTarefaInexistente(c, resultado.motivo);
    }
    if (resultado.tarefa.usuarioId !== c.get('usuarioId')) {
      return respondTarefaInexistente(c, 'tarefa_de_outro_usuario');
    }
    c.set('tarefa', resultado.tarefa);
    await next();
    return;
  };
}
