import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAMANHO_MAXIMO_DO_FLUXO, createInvocador } from '../src/agente.js';
import { AVISO_SEM_CONFERENCIA } from '../src/mensagens.js';
import {
  AUTORIZACOES_RECUSADAS,
  EXEMPLOS_DO_AGENTE,
  TAREFA,
  TAREFA_DE_OUTRO,
  TAREFA_INEXISTENTE,
  buildCabecalhos,
  buildFluxo,
  buildPost,
  createAgenteFalso,
  createCenario,
  getEventos,
} from './apoio.js';

const CAMINHO = `/tarefas/${TAREFA}/mensagens`;
const PERGUNTA = { pergunta: 'Somos 4, barco hoje?' };
const RESUMO = (getEventos('turno_com_compra').at(-1) as { resumo: Record<string, unknown> })
  .resumo;

const RESUMO_GRAVADO = { ...RESUMO, avisos: [AVISO_SEM_CONFERENCIA] };
const STATUS_POR_EXEMPLO: Record<string, number> = {
  turno_com_compra: 200,
  turno_com_oferta: 200,
  falha_no_turno: 502,
  buyer_sem_resposta: 200,
  turno_em_andamento: 409,
  agente_indisponivel: 502,
};

const FLUXO_VALIDO = buildFluxo(['Oi', { resumo: RESUMO }]);

function createRespostaDoAgente(fluxo: string, opcoes: ResponseInit = {}): Response {
  return new Response(fluxo, { headers: { 'Content-Type': 'text/event-stream' }, ...opcoes });
}

const EXEMPLOS_DO_FLUXO = (
  JSON.parse(readFileSync(new URL('../../contrato/fluxo.json', import.meta.url), 'utf8')) as {
    exemplos: { nome: string; eventos: { fim?: { oferta?: { id: string } } }[] }[];
  }
).exemplos;

function createRespostaDoAgenteAberta(
  start: (controle: ReadableStreamDefaultController<Uint8Array>) => void,
): Response {
  return new Response(new ReadableStream<Uint8Array>({ start }), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function buildPostEmFluxo(corpo: unknown = PERGUNTA): RequestInit {
  return buildPost(corpo, { ...buildCabecalhos(), Accept: 'text/event-stream' });
}

describe('pedido ao agente', () => {
  it.each(EXEMPLOS_DO_AGENTE)('segue o contrato: $nome', async ({ nome, pedido, resposta }) => {
    const falso = createAgenteFalso(resposta.eventos);
    if (resposta.eventos === undefined) {
      falso.responder = () =>
        Promise.resolve(Response.json(resposta.corpo, { status: resposta.status }));
    }
    const { app, agente } = createCenario({}, falso);
    const recebida = await app.request(CAMINHO, buildPost({ pergunta: pedido.corpo.pergunta }));
    expect(recebida.status).toBe(STATUS_POR_EXEMPLO[nome]);
    expect(agente.pedidos).toHaveLength(1);
    const enviado = agente.pedidos[0];
    const cabecalhos = new Headers(enviado?.opcoes.headers);
    expect(enviado?.url).toBe('http://127.0.0.1:8080/invocations');
    expect(enviado?.opcoes).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(cabecalhos.get('X-Amzn-Bedrock-AgentCore-Runtime-Session-Id')).toBe(pedido.sessao);
    expect(JSON.parse(enviado?.opcoes.body as string)).toEqual({
      tarefaId: pedido.corpo.tarefaId,
      pergunta: pedido.corpo.pergunta,
    });

    await app.request(CAMINHO, buildPostEmFluxo({ pergunta: pedido.corpo.pergunta }));
    expect(JSON.parse(agente.pedidos[1]?.opcoes.body as string)).toEqual(pedido.corpo);
  });

  it('não leva o token nem quem é o usuário', async () => {
    const { app, agente, linhas } = createCenario();
    const cabecalhos = buildCabecalhos();
    await app.request(CAMINHO, buildPost(PERGUNTA, cabecalhos));
    const enviado = agente.pedidos[0]?.opcoes;
    expect([...new Headers(enviado?.headers).keys()].sort()).toEqual([
      'content-type',
      'x-amzn-bedrock-agentcore-runtime-session-id',
    ]);
    const token = cabecalhos.Authorization?.replace('Bearer ', '') ?? '';
    expect(JSON.stringify([enviado, linhas])).not.toContain(token);
    expect(linhas.join()).not.toContain(PERGUNTA.pergunta);
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({
      rota: '/tarefas/{id}/mensagens',
      tarefaId: TAREFA,
      status: 200,
    });
  });
});

describe('recusas sem chamar o agente', () => {
  it.each(AUTORIZACOES_RECUSADAS)('autorização %s', async (_caso, build) => {
    const { app, agente, dynamo } = createCenario();
    const autorizacao = build();
    const resposta = await app.request(
      CAMINHO,
      buildPost(PERGUNTA, autorizacao === undefined ? {} : { Authorization: autorizacao }),
    );
    expect(resposta.status).toBe(401);
    expect(agente.pedidos).toEqual([]);
    expect(dynamo.comandos).toEqual([]);
  });

  it.each([TAREFA_DE_OUTRO, TAREFA_INEXISTENTE, 'nao-e-uuid'])('tarefa %s', async (tarefa) => {
    const { app, agente } = createCenario();
    const resposta = await app.request(`/tarefas/${tarefa}/mensagens`, buildPost(PERGUNTA));
    expect(resposta.status).toBe(404);
    expect(agente.pedidos).toEqual([]);
  });

  it.each([
    ['sem pergunta', {}],
    ['vazia', { pergunta: '  \n ' }],
    ['só com caractere de controle', { pergunta: '\u001f\u0085' }],
    ['com texto mal formado', { pergunta: 'a\ud800' }],
    ['longa demais', { pergunta: 'a'.repeat(2001) }],
    ['de outro tipo', { pergunta: ['Oi'] }],
    ['com teto', { ...PERGUNTA, teto: '1,00' }],
    ['com outra tarefa', { ...PERGUNTA, tarefaId: TAREFA_DE_OUTRO }],
    ['que não é JSON', '{'],
  ])('mensagem %s', async (_caso, corpo) => {
    const { app, agente } = createCenario();
    const resposta = await app.request(CAMINHO, buildPost(corpo));
    expect(resposta.status).toBe(400);
    expect(agente.pedidos).toEqual([]);
  });
});

describe('formato do pedido', () => {
  it.each<[string, number, () => RequestInit]>([
    [
      'sem Content-Type JSON',
      415,
      () => ({
        ...buildPost(PERGUNTA),
        headers: { ...buildCabecalhos(), 'Content-Type': 'text/plain' },
      }),
    ],
    ['com corpo acima de 8 KB', 413, () => buildPost({ pergunta: 'a'.repeat(9000) })],
  ])('%s vira %i antes de ler a tabela', async (_caso, status, build) => {
    const { app, agente, dynamo } = createCenario();
    const resposta = await app.request(CAMINHO, build());
    expect(resposta.status).toBe(status);
    expect(dynamo.comandos).toEqual([]);
    expect(agente.pedidos).toEqual([]);
  });
});

describe('resumo devolvido', () => {
  const CONFERIDO = {
    ...RESUMO,
    disponivel: '10000',
    reservado: '10000',
    compras: [
      ...(RESUMO.compras as unknown[]),
      {
        reservaId: '1c9d4d5e-3b7d-4bad-9bdd-2b0d7b3dcb6d',
        rota: 'agenda',
        valor: '10000',
        estado: 'incerta',
        criadaEm: '2026-12-14T16:06:00.000Z',
      },
    ],
    avisos: ['Conferido pelo buyer.'],
  };

  it.each([
    ['com sucesso', 200, ['Oi', { resumo: CONFERIDO }]],
    ['com falha', 502, [{ erro: { tipo: 'falha_no_turno' } }, { resumo: CONFERIDO }]],
  ])('é o do buyer, não o gravado, num turno %s', async (_caso, status, eventos) => {
    const { app } = createCenario({}, createAgenteFalso(eventos));
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(resposta.status).toBe(status);
    expect(await resposta.json()).toMatchObject({ resumo: CONFERIDO });
  });

  it('gravado é lido depois do turno, com o saldo já reduzido pela compra', async () => {
    const agente = createAgenteFalso();
    const { app, dynamo, linhas } = createCenario({}, agente);
    agente.responder = () => {
      Object.assign(dynamo.itens[0] ?? {}, { disponivel: 0, reservado: 20_000 });
      return Promise.reject(new TypeError('fetch failed'));
    };
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(await resposta.json()).toMatchObject({
      resumo: { disponivel: '0', reservado: '20000', avisos: [AVISO_SEM_CONFERENCIA] },
    });
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({
      status: 502,
      tipo: 'agente',
      motivo: 'fora_do_ar',
    });
  });

  it('nulo num turno com sucesso aparece no log', async () => {
    const agente = createAgenteFalso(getEventos('buyer_sem_resposta'));
    const { app, dynamo, linhas } = createCenario({}, agente);
    const responder = agente.responder;
    agente.responder = () => {
      dynamo.falhas.Query = new Error('tabela fora do ar');
      return responder();
    };
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ resposta: 'Oi!', resumo: null });
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({ detalhe: 'resumo_indisponivel' });
  });
});

describe('resposta do agente', () => {
  it('junta os trechos e aceita a pergunta no limite', async () => {
    const { app } = createCenario(
      {},
      createAgenteFalso(['Há vagas ', 'às 15h.\nBom passeio!', { resumo: RESUMO }]),
    );
    const resposta = await app.request(CAMINHO, buildPost({ pergunta: 'a'.repeat(2000) }));
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      resposta: 'Há vagas às 15h.\nBom passeio!',
      resumo: RESUMO,
    });
  });

  it('usa o resumo gravado quando o buyer não respondeu ao agente', async () => {
    const { app } = createCenario({}, createAgenteFalso(getEventos('buyer_sem_resposta')));
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(await resposta.json()).toEqual({
      resposta: 'Oi!',
      resumo: RESUMO_GRAVADO,
    });
  });

  it.each<[string, string, () => Promise<Response>]>([
    ['agente desligado', 'fora_do_ar', () => Promise.reject(new TypeError('fetch failed'))],
    ['erro 500', 'fora_do_ar', () => Promise.resolve(new Response('{}', { status: 500 }))],
    [
      'erro 400 com fluxo válido',
      'resposta_invalida',
      () => Promise.resolve(createRespostaDoAgente(FLUXO_VALIDO, { status: 400 })),
    ],
    [
      'fluxo válido sem SSE',
      'resposta_invalida',
      () =>
        Promise.resolve(new Response(FLUXO_VALIDO, { headers: { 'Content-Type': 'text/plain' } })),
    ],
  ])('%s vira 502 com o resumo gravado', async (_caso, motivo, responder) => {
    const agente = createAgenteFalso();
    agente.responder = responder;
    const { app } = createCenario({}, agente);
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(resposta.status).toBe(502);
    expect(await resposta.json()).toMatchObject({
      erro: { tipo: 'agente', motivo },
      resumo: RESUMO_GRAVADO,
    });
    expect(agente.pedidos).toHaveLength(1);
  });

  it.each<[string, unknown[]]>([
    ['cortado antes do resumo', ['Há vagas']],
    ['com evento desconhecido', [{ error: 'segredo interno' }, { resumo: RESUMO }]],
    ['com resumo de outra tarefa', ['Oi', { resumo: { ...RESUMO, tarefaId: TAREFA_DE_OUTRO } }]],
    ['com resumo fora do formato', ['Oi', { resumo: { ...RESUMO, teto: 'muito' } }]],
    ['com texto depois do resumo', [{ resumo: RESUMO }, 'depois']],
    ['grande demais', ['a'.repeat(TAMANHO_MAXIMO_DO_FLUXO), { resumo: RESUMO }]],
  ])('fluxo %s vira 502, sem repassar o conteúdo', async (caso, eventos) => {
    const { app } = createCenario({}, createAgenteFalso(eventos));
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    const texto = await resposta.text();
    expect(resposta.status).toBe(502);
    expect(JSON.parse(texto)).toMatchObject({
      erro: { motivo: 'resposta_invalida' },
      resumo:
        caso === 'com evento desconhecido' || caso === 'com texto depois do resumo'
          ? RESUMO
          : RESUMO_GRAVADO,
    });
    expect(texto).not.toContain('segredo');
    expect(texto).not.toContain(TAREFA_DE_OUTRO);
  });

  it('devolve resumo nulo quando nem a tabela responde', async () => {
    const agente = createAgenteFalso();
    const { app, dynamo } = createCenario({}, agente);
    agente.responder = () => {
      dynamo.falhas.Query = new Error('tabela fora do ar');
      return Promise.reject(new TypeError('fetch failed'));
    };
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(resposta.status).toBe(502);
    expect(await resposta.json()).toMatchObject({ resumo: null });
  });

  it('desiste depois do prazo', async () => {
    const invocar = createInvocador({
      url: 'http://127.0.0.1:8080',
      prazoMs: 10,
      buscar: (_url, opcoes) =>
        new Promise((_resolve, reject) => {
          opcoes?.signal?.addEventListener('abort', () => {
            reject(new Error('abortado'));
          });
        }),
    });
    expect(await invocar({ tarefaId: TAREFA, ...PERGUNTA })).toEqual({
      ok: false,
      motivo: 'prazo',
      resumo: null,
    });
  });

  it('lê acentos partidos entre dois pedaços do fluxo', async () => {
    const bytes = new TextEncoder().encode(buildFluxo(['às 15h', { resumo: RESUMO }]));
    const corte = bytes.indexOf(0xc3) + 1;
    const agente = createAgenteFalso();
    agente.responder = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controle) {
              controle.enqueue(bytes.slice(0, corte));
              controle.enqueue(bytes.slice(corte));
              controle.close();
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );
    const { app } = createCenario({}, agente);
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(await resposta.json()).toMatchObject({ resposta: 'às 15h' });
  });
});

describe('resposta em fluxo', () => {
  const ETAPA = { id: 1, acao: 'bilheteria', consulta: { tipo: 'barco' }, situacao: 'iniciada' };

  function parseEventos(texto: string): unknown[] {
    return texto
      .split('\n\n')
      .filter((bloco) => bloco !== '')
      .map((bloco) => JSON.parse(bloco.replace('data: ', '')) as unknown);
  }

  it.each(EXEMPLOS_DO_FLUXO)('segue o contrato do fluxo: $nome', async ({ nome, eventos }) => {
    const { app, linhas } = createCenario({}, createAgenteFalso(getEventos(nome)));
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('Content-Type')).toContain('text/event-stream');
    expect(resposta.headers.get('Cache-Control')).toBe('no-store');
    const recebidos = parseEventos(await resposta.text()) as typeof eventos;
    const id = recebidos.at(-1)?.fim?.oferta?.id;
    expect(recebidos).toEqual(
      eventos.map((evento) =>
        evento.fim?.oferta === undefined
          ? evento
          : { fim: { ...evento.fim, oferta: { ...evento.fim.oferta, id } } },
      ),
    );
    expect(linhas).toHaveLength(1);
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({ status: 200, tarefaId: TAREFA });
  });

  it('entrega o primeiro trecho antes de o agente terminar', async () => {
    const agente = createAgenteFalso();
    let concluir: () => void = () => undefined;
    agente.responder = () =>
      Promise.resolve(
        createRespostaDoAgenteAberta((controle) => {
          controle.enqueue(new TextEncoder().encode(buildFluxo([{ etapa: ETAPA }])));
          concluir = () => {
            controle.enqueue(new TextEncoder().encode(buildFluxo(['Oi', { resumo: RESUMO }])));
            controle.close();
          };
        }),
      );
    const { app, linhas } = createCenario({}, agente);
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    const leitor = (resposta.body as ReadableStream<Uint8Array>).getReader();
    const primeiro = await leitor.read();
    expect(parseEventos(new TextDecoder().decode(primeiro.value))).toEqual([{ etapa: ETAPA }]);
    expect(linhas).toEqual([]);
    concluir();
    let restante = '';
    for (let parte = await leitor.read(); !parte.done; parte = await leitor.read()) {
      restante += new TextDecoder().decode(parte.value);
    }
    expect(parseEventos(restante)).toEqual([
      { texto: 'Oi' },
      { fim: { erro: null, resumo: RESUMO } },
    ]);
  });

  it('descarta da resposta completa o texto escrito antes de uma consulta', async () => {
    const eventos = [
      'Vou comprar a bilheteria.',
      { etapa: { ...ETAPA, situacao: 'iniciada' } },
      { etapa: ETAPA },
      'Recomendo o das 16:00.',
      { resumo: RESUMO },
    ];
    const { app } = createCenario({}, createAgenteFalso(eventos));
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(await resposta.json()).toMatchObject({ resposta: 'Recomendo o das 16:00.' });
  });

  it.each([
    ['usa o texto escrito antes do cartão quando nada vem depois', [], 'Recomendo o das 16:00.'],
    ['prefere o texto escrito depois do cartão', ['O das 17:30.'], 'O das 17:30.'],
  ])('%s', async (_caso, depois, esperada) => {
    const cartao = { id: 2, acao: 'indicacao', situacao: 'iniciada', consulta: {} };
    const eventos = ['Recomendo o das 16:00.', { etapa: cartao }, ...depois, { resumo: RESUMO }];
    const { app } = createCenario({}, createAgenteFalso(eventos));
    const resposta = await app.request(CAMINHO, buildPost(PERGUNTA));
    expect(await resposta.json()).toMatchObject({ resposta: esperada });
  });

  it('envia só o fim quando o agente conclui sem texto nem etapa', async () => {
    const { app } = createCenario({}, createAgenteFalso([{ resumo: RESUMO }]));
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    expect(resposta.status).toBe(200);
    expect(parseEventos(await resposta.text())).toEqual([{ fim: { erro: null, resumo: RESUMO } }]);
  });

  it('avisa no fim quando a resposta falha depois de começar', async () => {
    const { app, linhas } = createCenario(
      {},
      createAgenteFalso([{ etapa: ETAPA }, 'Há va', { erro: { tipo: 'falha_no_turno' } }]),
    );
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    expect(parseEventos(await resposta.text()).at(-1)).toMatchObject({
      fim: { erro: { tipo: 'agente', motivo: 'falha_no_turno' }, resumo: RESUMO_GRAVADO },
    });
    expect(JSON.parse(linhas[0] ?? '')).toMatchObject({ status: 200, motivo: 'falha_no_turno' });
  });

  it('termina de ler o agente mesmo se quem pediu desconectar', async () => {
    const { app, linhas } = createCenario();
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    await resposta.body?.cancel();
    await expect.poll(() => linhas.length).toBe(1);
  });

  it.each([
    ['turno_em_andamento', 409],
    ['falha_no_turno', 502],
  ])('%s antes do primeiro trecho vira erro comum', async (nome, status) => {
    const { app } = createCenario({}, createAgenteFalso(getEventos(nome)));
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    expect(resposta.status).toBe(status);
    expect(await resposta.json()).toMatchObject({ erro: { tipo: 'agente', motivo: nome } });
  });

  it.each([
    ['com ação desconhecida', { ...ETAPA, acao: 'ingresso' }],
    ['com parâmetro fora do formato', { ...ETAPA, consulta: { tipo: '<b>barco</b>' } }],
  ])('não repassa etapa %s', async (_caso, etapa) => {
    const { app } = createCenario({}, createAgenteFalso([{ etapa }, 'Oi', { resumo: RESUMO }]));
    const resposta = await app.request(CAMINHO, buildPostEmFluxo());
    expect(resposta.status).toBe(502);
    expect(await resposta.json()).toMatchObject({ erro: { motivo: 'resposta_invalida' } });
  });
});
