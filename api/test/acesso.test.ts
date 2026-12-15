import { FetchError } from 'aws-jwt-verify/error';
import { describe, expect, it } from 'vitest';
import {
  AUTORIZACOES_RECUSADAS,
  TAREFA,
  buildCabecalhos,
  createCenario,
  createJwksFalso,
  createToken,
  createVerificadorFalso,
} from './apoio.js';

const PEDIDOS: [string, string][] = [
  ['POST', '/tarefas'],
  ['GET', `/tarefas/${TAREFA}`],
  ['POST', `/tarefas/${TAREFA}/mensagens`],
  ['DELETE', '/tarefas'],
  ['GET', '/tarefas/rota/desconhecida'],
];

const CORPO_DO_401 = {
  erro: {
    tipo: 'nao_autenticado',
    motivo: 'token',
    mensagem: 'É preciso entrar com a sua conta para usar esta rota.',
  },
};

describe.each(PEDIDOS)('autenticação em %s %s', (method, caminho) => {
  it.each(AUTORIZACOES_RECUSADAS)(
    'responde 401 fixo com autorização %s, sem tocar na tabela',
    async (_caso, build) => {
      const { app, dynamo, linhas } = createCenario();
      const autorizacao = build();
      const resposta = await app.request(caminho, {
        method,
        headers: autorizacao === undefined ? {} : { Authorization: autorizacao },
      });
      expect(resposta.status).toBe(401);
      expect(resposta.headers.get('WWW-Authenticate')).toBe('Bearer');
      expect(await resposta.json()).toEqual(CORPO_DO_401);
      expect(dynamo.comandos).toEqual([]);
      expect(linhas).toHaveLength(1);
      if (autorizacao !== undefined && autorizacao !== '') {
        expect(linhas[0]).not.toContain(autorizacao.replace(/^\w+ /, ''));
      }
    },
  );

  it('responde 503 quando o JWKS não pode ser buscado, sem tocar na tabela', async () => {
    const jwks = createJwksFalso(() => {
      throw new FetchError('https://exemplo', 'sem rede');
    });
    const { app, dynamo } = createCenario({ verificar: createVerificadorFalso(jwks) });
    const resposta = await app.request(caminho, { method, headers: buildCabecalhos() });
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toEqual({
      erro: {
        tipo: 'indisponivel',
        motivo: 'autenticacao',
        mensagem: 'Não foi possível conferir o login agora. Tente de novo em instantes.',
      },
    });
    expect(dynamo.comandos).toEqual([]);
  });
});

describe('autenticação', () => {
  it('não lê o corpo antes de recusar', async () => {
    const { app } = createCenario();
    const pedido = new Request('http://localhost/tarefas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"teto":"0,05"}',
    });
    expect((await app.request(pedido)).status).toBe(401);
    expect(pedido.bodyUsed).toBe(false);
  });

  it('não aceita token em cookie nem na URL', async () => {
    const { app, dynamo, linhas } = createCenario();
    const token = createToken();
    const resposta = await app.request(`/tarefas/${TAREFA}?access_token=${token}`, {
      headers: { Cookie: `access_token=${token}; Authorization=Bearer ${token}` },
    });
    expect(resposta.status).toBe(401);
    expect(dynamo.comandos).toEqual([]);
    expect(linhas.join('')).not.toContain(token);
  });

  it('com token válido, responde 404 em rota desconhecida', async () => {
    const { app, dynamo } = createCenario();
    const resposta = await app.request('/tarefas/rota/desconhecida', {
      headers: buildCabecalhos(),
    });
    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toMatchObject({ erro: { motivo: 'caminho' } });
    expect(dynamo.comandos).toEqual([]);
  });
});
