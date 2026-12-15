import { FetchError } from 'aws-jwt-verify/error';
import { describe, expect, it } from 'vitest';
import {
  AUTORIZACOES_RECUSADAS,
  OFERTA,
  OUTRO_USUARIO,
  TAREFA,
  buildCabecalhos,
  createCenario,
  createJwksFalso,
  createToken,
  createVerificadorFalso,
} from './apoio.js';

const ROTAS: [string, string, unknown?][] = [
  ['POST', '/tarefas', { teto: '0,05' }],
  ['GET', `/tarefas/${TAREFA}`],
  ['POST', `/tarefas/${TAREFA}/mensagens`, { pergunta: 'Compre as vagas do barco.' }],
  ['POST', `/tarefas/${TAREFA}/reservas`, { ofertaId: OFERTA }],
];
const ROTAS_DO_PASSAGEIRO: [string, string, unknown?][] = [
  ['GET', '/passageiro'],
  ['POST', `/passageiro/reservas/${OFERTA}/cancelamento`],
];
const PEDIDOS: [string, string, unknown?][] = [
  ...ROTAS,
  ...ROTAS_DO_PASSAGEIRO,
  ['DELETE', '/tarefas'],
  ['GET', '/tarefas/rota/desconhecida'],
];

const CAMINHOS_DOS_MIDDLEWARES = ['/*', '/tarefas/*', '/passageiro/*'];

function buildPedido(method: string, corpo: unknown, autorizacao: string | undefined): RequestInit {
  return {
    method,
    headers: {
      ...(autorizacao === undefined ? {} : { Authorization: autorizacao }),
      ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  };
}

const CORPO_DO_401 = {
  erro: {
    tipo: 'nao_autenticado',
    motivo: 'token',
    mensagem: 'É preciso entrar com a sua conta para usar esta rota.',
  },
};

describe.each(PEDIDOS)('autenticação em %s %s', (method, caminho, corpo) => {
  it.each(AUTORIZACOES_RECUSADAS)(
    'responde 401 fixo com autorização %s, sem criar tarefa nem chamar o agente',
    async (_caso, build) => {
      const { app, dynamo, linhas, agente } = createCenario();
      const autorizacao = build();
      const resposta = await app.request(caminho, buildPedido(method, corpo, autorizacao));
      expect(resposta.status).toBe(401);
      expect(resposta.headers.get('WWW-Authenticate')).toBe('Bearer');
      expect(await resposta.json()).toEqual(CORPO_DO_401);
      expect(dynamo.comandos).toEqual([]);
      expect(agente.pedidos).toEqual([]);
      expect(linhas).toHaveLength(1);
      if (autorizacao !== undefined && autorizacao !== '') {
        expect(linhas[0]).not.toContain(autorizacao.replace(/^\w+ /, ''));
      }
    },
  );

  it('responde 503 quando o JWKS não pode ser buscado, sem criar tarefa nem chamar o agente', async () => {
    const jwks = createJwksFalso(() => {
      throw new FetchError('https://exemplo', 'sem rede');
    });
    const { app, dynamo, agente } = createCenario({ verificar: createVerificadorFalso(jwks) });
    const resposta = await app.request(
      caminho,
      buildPedido(method, corpo, `Bearer ${createToken()}`),
    );
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toEqual({
      erro: {
        tipo: 'indisponivel',
        motivo: 'autenticacao',
        mensagem: 'Não foi possível conferir o login agora. Tente de novo em instantes.',
      },
    });
    expect(dynamo.comandos).toEqual([]);
    expect(agente.pedidos).toEqual([]);
  });
});

describe('rotas protegidas', () => {
  it('são todas as rotas da API', () => {
    const { app } = createCenario();
    const registradas = app.routes
      .filter(({ method, path }) => method !== 'ALL' || !CAMINHOS_DOS_MIDDLEWARES.includes(path))
      .map(({ method, path }) => `${method} ${path}`);
    expect([...new Set(registradas)].sort()).toEqual(
      [...ROTAS, ...ROTAS_DO_PASSAGEIRO]
        .map(([method, caminho]) => `${method} ${caminho.replace(/[0-9a-f-]{36}/, ':id')}`)
        .sort(),
    );
  });

  it.each(ROTAS)('%s %s chega à tabela com token válido', async (method, caminho, corpo) => {
    const { app, dynamo } = createCenario();
    const resposta = await app.request(
      caminho,
      buildPedido(method, corpo, `Bearer ${createToken()}`),
    );
    expect(resposta.ok).toBe(true);
    expect(dynamo.comandos).not.toEqual([]);
  });

  it.each(ROTAS.slice(1))(
    '%s %s de outra pessoa vira 404, sem chamar o agente',
    async (method, caminho, corpo) => {
      const { app, agente } = createCenario();
      const token = createToken({ conteudo: { sub: OUTRO_USUARIO } });
      const resposta = await app.request(caminho, buildPedido(method, corpo, `Bearer ${token}`));
      expect(resposta.status).toBe(404);
      expect(agente.pedidos).toEqual([]);
    },
  );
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
