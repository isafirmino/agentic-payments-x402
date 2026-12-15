import { describe, expect, it } from 'vitest';
import {
  OUTRO_USUARIO,
  TAREFA,
  TAREFA_DE_OUTRO,
  TAREFA_INEXISTENTE,
  USUARIO,
  buildCabecalhos,
  buildItemDaReserva,
  buildItemDaTarefa,
  buildPost,
  createCenario,
  createToken,
} from './apoio.js';

const ORIGEM = 'https://viagens.exemplo.com';

function createErro(nome: string): Error {
  const erro = new Error('detalhe com arn:aws:iam::123456789012:user/alguem');
  erro.name = nome;
  return erro;
}

describe('POST /tarefas', () => {
  it.each([
    ['com vírgula', { teto: '0,03' }, 30_000],
    ['com ponto', { teto: '0.5' }, 500_000],
    ['padrão', {}, 50_000],
    ['zero', { teto: '0' }, 0],
    ['máximo', { teto: '1,00' }, 1_000_000],
  ])('cria a tarefa com teto %s para o sub do token', async (_caso, corpo, teto) => {
    const { app, dynamo } = createCenario({ agora: () => new Date('2026-12-15T12:00:00Z') });
    const resposta = await app.request('/tarefas', buildPost(corpo));
    const recebida = (await resposta.json()) as { tarefaId: string };
    expect(resposta.status).toBe(201);
    expect(recebida).toEqual({
      tarefaId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      teto: String(teto),
      disponivel: String(teto),
      reservado: '0',
      gastoConfirmado: '0',
      compras: [],
      avisos: [],
    });
    expect(dynamo.comandos.map(({ tipo }) => tipo)).toEqual(['Put']);
    expect(dynamo.comandos[0]?.entrada.Item).toMatchObject({
      pk: `TAREFA#${recebida.tarefaId}`,
      usuarioId: USUARIO,
      teto,
      disponivel: teto,
      criadaEm: '2026-12-15T12:00:00.000Z',
    });
  });

  it('a tarefa criada é lida pelo dono e por mais ninguém', async () => {
    const { app } = createCenario();
    const criada = await app.request('/tarefas', buildPost({}));
    const { tarefaId } = (await criada.json()) as { tarefaId: string };
    const doDono = await app.request(`/tarefas/${tarefaId}`, { headers: buildCabecalhos() });
    expect(doDono.status).toBe(200);
    const outro = createToken({ conteudo: { sub: OUTRO_USUARIO } });
    const deOutro = await app.request(`/tarefas/${tarefaId}`, {
      headers: buildCabecalhos(`Bearer ${outro}`),
    });
    expect(deOutro.status).toBe(404);
  });

  it.each([
    ['acima de 1,00', { teto: '1,000001' }, 'teto'],
    ['negativo', { teto: '-0,01' }, 'teto'],
    ['em notação científica', { teto: '1e-2' }, 'teto'],
    ['com mais de 6 casas', { teto: '0,0000001' }, 'teto'],
    ['vazio', { teto: '' }, 'teto'],
    ['numérico', { teto: 0.05 }, 'esquema'],
    ['nulo', { teto: null }, 'esquema'],
    ['com campo a mais', { teto: '0,05', usuarioId: OUTRO_USUARIO }, 'esquema'],
    ['com __proto__', '{"__proto__":{"teto":"1"}}', 'esquema'],
    ['em lista', [], 'esquema'],
    ['corpo nulo', 'null', 'esquema'],
    ['corpo vazio', '', 'json'],
    ['JSON quebrado', '{"teto":', 'json'],
  ])('recusa teto ou corpo %s com 400, sem gravar', async (_caso, corpo, motivo) => {
    const { app, dynamo } = createCenario();
    const resposta = await app.request('/tarefas', buildPost(corpo));
    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toMatchObject({ erro: { tipo: 'pedido_invalido', motivo } });
    expect(dynamo.comandos).toEqual([]);
  });

  it.each([
    ['sem tamanho declarado', {}],
    ['com tamanho declarado', { 'Content-Length': '8193' }],
  ])('recusa corpo acima de 8 KB %s', async (_caso, cabecalhos) => {
    const { app, dynamo } = createCenario();
    const corpo = JSON.stringify({ teto: '0'.repeat(8193 - 11) });
    expect(corpo).toHaveLength(8193);
    const resposta = await app.request(
      '/tarefas',
      buildPost(corpo, { ...buildCabecalhos(), ...cabecalhos }),
    );
    expect(resposta.status).toBe(413);
    expect(await resposta.json()).toMatchObject({ erro: { motivo: 'tamanho' } });
    expect(dynamo.comandos).toEqual([]);
  });

  it('aceita o limite exato de 8 KB e chega à validação do teto', async () => {
    const { app } = createCenario();
    const resposta = await app.request('/tarefas', buildPost({ teto: '0'.repeat(8192 - 11) }));
    expect(resposta.status).toBe(400);
  });

  it.each([['text/plain'], ['application/x-www-form-urlencoded'], ['application/jsonp']])(
    'recusa Content-Type %s com 415',
    async (tipo) => {
      const { app, dynamo } = createCenario();
      const resposta = await app.request(
        '/tarefas',
        buildPost({}, { ...buildCabecalhos(), 'Content-Type': tipo }),
      );
      expect(resposta.status).toBe(415);
      expect(dynamo.comandos).toEqual([]);
    },
  );

  it('aceita Content-Type com charset', async () => {
    const { app } = createCenario();
    const resposta = await app.request(
      '/tarefas',
      buildPost({}, { ...buildCabecalhos(), 'Content-Type': 'Application/JSON; charset=utf-8' }),
    );
    expect(resposta.status).toBe(201);
  });
});

describe('GET /tarefas/{id}', () => {
  it('lista as compras em ordem de criação, com hash só quando existe', async () => {
    const { app, dynamo } = createCenario();
    dynamo.itens.push(
      buildItemDaReserva({
        sk: 'RESERVA#1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed',
        rota: 'agenda',
        valor: 10_000,
        estado: 'incerta',
        criadaEm: '2026-12-14T16:01:00.000Z',
        hash: undefined,
      }),
      buildItemDaReserva({ sk: 'RESERVA#quebrada' }),
    );
    const resposta = await app.request(`/tarefas/${TAREFA}`, { headers: buildCabecalhos() });
    const corpo = (await resposta.json()) as {
      compras: Record<string, string>[];
      avisos: string[];
    };
    expect(resposta.status).toBe(200);
    expect(corpo.compras.map(({ rota }) => rota)).toEqual(['agenda', 'bilheteria']);
    expect(corpo.compras[0]).not.toHaveProperty('hash');
    expect(corpo.avisos).toEqual(['1 compra(s) com dados inválidos ficaram de fora da lista.']);
  });

  it('dá a mesma resposta para tarefa inexistente, malformada, de outro e inconsistente', async () => {
    const { app, dynamo } = createCenario();
    const inconsistente = '5b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
    dynamo.itens.push(buildItemDaTarefa(inconsistente, OUTRO_USUARIO, { disponivel: 1 }));
    const respostas = await Promise.all(
      [TAREFA_INEXISTENTE, 'nao-e-uuid', TAREFA_DE_OUTRO, inconsistente, '%00'].map(async (id) => {
        const resposta = await app.request(`/tarefas/${id}`, { headers: buildCabecalhos() });
        return {
          status: resposta.status,
          cabecalhos: [...resposta.headers],
          corpo: await resposta.text(),
        };
      }),
    );
    expect(respostas[0]?.status).toBe(404);
    for (const resposta of respostas) {
      expect(resposta).toEqual(respostas[0]);
    }
    expect(dynamo.comandos.map(({ tipo }) => tipo)).not.toContain('Query');
  });
});

describe('falha da tabela', () => {
  it.each([
    ['ao criar', 'Put' as const, '/tarefas', buildPost({})],
    ['ao ler a tarefa', 'Get' as const, `/tarefas/${TAREFA}`, { headers: buildCabecalhos() }],
    ['ao ler as compras', 'Query' as const, `/tarefas/${TAREFA}`, { headers: buildCabecalhos() }],
  ])('%s responde 503 sem detalhe da AWS', async (_caso, comando, caminho, init) => {
    const { app, dynamo, linhas } = createCenario();
    dynamo.falhas[comando] = createErro('AccessDeniedException');
    const resposta = await app.request(caminho, init);
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toEqual({
      erro: {
        tipo: 'indisponivel',
        motivo: 'tabela',
        mensagem: 'Não foi possível acessar as tarefas agora. Tente de novo em instantes.',
      },
    });
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({
      status: 503,
      detalhe: 'Sem permissão para acessar a tabela do orçamento.',
    });
    expect(linhas.join('')).not.toContain('arn:aws');
  });
});

describe('CORS', () => {
  const preflight = (origem: string) => ({
    method: 'OPTIONS',
    headers: {
      Origin: origem,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });

  it('libera só a origem configurada, sem credenciais', async () => {
    const { app, dynamo } = createCenario({ origemDoFrontend: ORIGEM });
    const resposta = await app.request('/tarefas', preflight(ORIGEM));
    expect(resposta.status).toBe(204);
    expect(resposta.headers.get('Access-Control-Allow-Origin')).toBe(ORIGEM);
    expect(resposta.headers.get('Access-Control-Allow-Methods')).toBe('GET,POST');
    expect(resposta.headers.get('Access-Control-Allow-Headers')).toBe('Authorization,Content-Type');
    expect(resposta.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(dynamo.comandos).toEqual([]);
  });

  it('deixa a origem configurada ler também as recusas', async () => {
    const { app } = createCenario({ origemDoFrontend: ORIGEM });
    const resposta = await app.request('/tarefas', { method: 'POST', headers: { Origin: ORIGEM } });
    expect(resposta.status).toBe(401);
    expect(resposta.headers.get('Access-Control-Allow-Origin')).toBe(ORIGEM);
    expect(resposta.headers.get('Vary')).toContain('Origin');
  });

  it.each([
    ['outra origem', ORIGEM, 'https://viagens.exemplo.com.atacante.com'],
    ['outra porta', ORIGEM, `${ORIGEM}:8443`],
    ['origem nula', ORIGEM, 'null'],
    ['qualquer origem sem configuração', undefined, ORIGEM],
  ])('não libera %s', async (_caso, origemDoFrontend, origem) => {
    const { app } = createCenario(origemDoFrontend === undefined ? {} : { origemDoFrontend });
    const previa = await app.request('/tarefas', preflight(origem));
    const pedido = await app.request(`/tarefas/${TAREFA}`, {
      headers: { ...buildCabecalhos(), Origin: origem },
    });
    expect(previa.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(pedido.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('toda resposta', () => {
  it('leva Cache-Control: no-store', async () => {
    const { app } = createCenario({ origemDoFrontend: ORIGEM });
    const respostas = await Promise.all([
      app.request('/tarefas', buildPost({})),
      app.request(`/tarefas/${TAREFA}`, { headers: buildCabecalhos() }),
      app.request('/tarefas'),
      app.request('/nada'),
      app.request('/tarefas', { method: 'OPTIONS', headers: { Origin: ORIGEM } }),
    ]);
    expect(respostas.map(({ status }) => status)).toEqual([201, 200, 401, 404, 204]);
    for (const resposta of respostas) {
      expect(resposta.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('gera uma linha de log, sem token, usuário nem caminho livre', async () => {
    const { app, linhas } = createCenario();
    const token = createToken();
    const cabecalhos = buildCabecalhos(`Bearer ${token}`);
    const criada = await app.request('/tarefas', buildPost({}, cabecalhos));
    const { tarefaId } = (await criada.json()) as { tarefaId: string };
    await app.request(`/tarefas/${TAREFA}?nome=Maria`, { headers: cabecalhos });
    await app.request('/tarefas/maria@exemplo.com', { headers: cabecalhos });
    await app.request(`/${token}`, { headers: cabecalhos });
    const eventos = linhas.map((linha) => JSON.parse(linha) as Record<string, unknown>);
    const duracaoMs = expect.any(Number) as number;
    expect(eventos).toEqual([
      { metodo: 'POST', rota: '/tarefas', tarefaId, status: 201, duracaoMs },
      { metodo: 'GET', rota: '/tarefas/{id}', tarefaId: TAREFA, status: 200, duracaoMs },
      {
        metodo: 'GET',
        rota: '/tarefas/{id}',
        status: 404,
        duracaoMs,
        tipo: 'orcamento',
        motivo: 'tarefa_inexistente',
        detalhe: 'tarefa_inexistente',
      },
      {
        metodo: 'GET',
        rota: 'desconhecida',
        status: 404,
        duracaoMs,
        tipo: 'pedido_invalido',
        motivo: 'caminho',
      },
    ]);
    expect(linhas.join('')).not.toContain(token);
    expect(linhas.join('')).not.toContain(USUARIO);
  });

  it('esconde o detalhe de uma falha inesperada', async () => {
    const { app, linhas } = createCenario({
      origemDoFrontend: ORIGEM,
      verificar: () => Promise.reject(createErro('TypeError')),
    });
    const resposta = await app.request('/tarefas', {
      ...buildPost({}),
      headers: { Origin: ORIGEM },
    });
    expect(resposta.status).toBe(500);
    expect(resposta.headers.get('Access-Control-Allow-Origin')).toBe(ORIGEM);
    expect(resposta.headers.get('Cache-Control')).toBe('no-store');
    expect(await resposta.json()).toEqual({
      erro: { tipo: 'indisponivel', motivo: 'interno', mensagem: 'Falha interna da API.' },
    });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toContain('"detalhe":"TypeError"');
    expect(linhas[0]).not.toContain('arn:aws');
  });
});
