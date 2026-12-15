import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ResultadoDoPedido } from '../../src/cli/send-pedido.js';
import { CLIENT_ID, TAREFA, createCenario } from '../apoio.js';
import {
  HASH,
  RESUMO_COM_COMPRA,
  RESUMO_VAZIO,
  URL_DA_API,
  URL_DE_LOGIN,
  buildErro,
  buildResposta,
  createEnvioParaApp,
  hashDesafio,
  listLeituras,
  listMensagens,
  openServidor,
  runCli,
} from './apoio.js';

const LINHAS_DA_COMPRA = [
  '- bilheteria: 0,03 USDC, confirmada',
  `https://sepolia.basescan.org/tx/${HASH}`,
  'Teto 0,05 USDC: 0,03 gasto confirmado, 0,00 reservado, 0,02 disponível.',
];

describe('antes do login', () => {
  it.each([
    [['--teto', '1,01'], 'Teto acima do máximo de 1,00 USDC por tarefa'],
    [['--teto', 'abc'], 'Teto inválido'],
    [['--x'], 'Uso: npm run conversar'],
  ])('recusa %j sem abrir o login', async (argumentos, mensagem) => {
    const { codigo, saida, pedidos, entrada } = await runCli({ argumentos });
    expect(codigo).toBe(1);
    expect(saida).toContain(mensagem);
    expect(entrada).toBeUndefined();
    expect(pedidos).toEqual([]);
  });

  it('recusa configuração inválida sem abrir o login', async () => {
    const { codigo, saida, entrada } = await runCli({ env: {} });
    expect(codigo).toBe(1);
    expect(saida).toContain('COGNITO_URL_DE_LOGIN é obrigatório.');
    expect(entrada).toBeUndefined();
  });

  it('o comando real termina com erro para um teto inválido', async () => {
    const processo = spawn(
      process.execPath,
      ['--import', 'tsx', 'src/cli/conversar.ts', '--teto', '2'],
      { cwd: fileURLToPath(new URL('../..', import.meta.url)), env: {} },
    );
    const partes: string[] = [];
    processo.stdout.on('data', (parte: Buffer) => partes.push(parte.toString()));
    expect(await once(processo, 'close')).toEqual([1, null]);
    expect(partes.join('')).toContain('Teto acima do máximo');
  }, 20_000);
});

describe('login', () => {
  it('usa código de autorização com PKCE e state', async () => {
    const { entrada, pedidos } = await runCli();
    const parametros = Object.fromEntries(entrada?.searchParams ?? []);
    expect(entrada?.origin).toBe(URL_DE_LOGIN);
    expect(entrada?.pathname).toBe('/oauth2/authorize');
    expect(parametros).toMatchObject({
      response_type: 'code',
      client_id: CLIENT_ID,
      scope: 'openid',
      code_challenge_method: 'S256',
      redirect_uri: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/entrar$/) as string,
    });
    const troca = pedidos[0];
    const corpo = Object.fromEntries(new URLSearchParams(troca?.corpo));
    expect(troca?.url).toBe(`${URL_DE_LOGIN}/oauth2/token`);
    expect(corpo).toEqual({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code: 'codigo-do-cognito',
      redirect_uri: parametros.redirect_uri,
      code_verifier: expect.stringMatching(/^[\w-]{43}$/) as string,
    });
    expect(parametros.code_challenge).toBe(hashDesafio(corpo.code_verifier ?? ''));
    expect(parametros.state).toMatch(/^[\w-]{43}$/);
    expect(parametros.state).not.toBe(corpo.code_verifier);
    expect(entrada?.href).not.toContain(corpo.code_verifier);
  });

  it('para quando o Cognito devolve erro', async () => {
    const { codigo, saida, pedidos } = await runCli({
      navegador: (entrada) =>
        fetch(
          `${entrada.searchParams.get('redirect_uri') ?? ''}?error=access_denied&error_description=detalhe&state=${entrada.searchParams.get('state') ?? ''}`,
        ),
    });
    expect(codigo).toBe(1);
    expect(saida).toContain('O Cognito não concluiu o login.');
    expect(saida).not.toMatch(/access_denied|detalhe/);
    expect(pedidos).toEqual([]);
  });

  it('com state errado não troca o código e para no prazo', async () => {
    const { codigo, saida, pedidos } = await runCli({
      prazoDoLoginMs: 200,
      navegador: (entrada) =>
        fetch(`${entrada.searchParams.get('redirect_uri') ?? ''}?code=x&state=errado`),
    });
    expect(codigo).toBe(1);
    expect(saida).toContain('O login não foi concluído em 5 minutos.');
    expect(pedidos).toEqual([]);
  });

  it('explica a porta ocupada sem mostrar o endereço de login', async () => {
    const { servidor, porta } = await openServidor(() => undefined);
    const { codigo, saida, entrada } = await runCli({ porta });
    servidor.close();
    expect(codigo).toBe(1);
    expect(saida).toContain('A porta 8976');
    expect(entrada).toBeUndefined();
  });

  it.each<[string, ResultadoDoPedido, string]>([
    ['sem resposta', { ok: false, motivo: 'rede' }, 'Não foi possível falar com o Cognito'],
    ['recusada', buildResposta(400, { error: 'invalid_grant' }), 'O Cognito recusou'],
    ['com redirecionamento', buildResposta(302, undefined), 'O Cognito recusou'],
    [
      'sem access token',
      buildResposta(200, { id_token: 'segredo', token_type: 'Bearer' }),
      'fora do formato esperado',
    ],
  ])('para quando a troca do código vem %s', async (_, troca, mensagem) => {
    const { codigo, saida, pedidos } = await runCli({ troca });
    expect(codigo).toBe(1);
    expect(saida).toContain(mensagem);
    expect(saida).not.toMatch(/invalid_grant|segredo/);
    expect(pedidos).toHaveLength(1);
  });
});

describe('tarefa', () => {
  it('cria a tarefa e lê o resumo na API de verdade', async () => {
    const { app, dynamo } = createCenario();
    const { codigo, saida } = await runCli({
      argumentos: ['--teto', '0,03'],
      api: createEnvioParaApp(app),
      linhas: ['sair'],
    });
    expect(codigo).toBe(0);
    expect(saida).toMatch(/Tarefa [0-9a-f-]{36} criada com teto de 0,03 USDC\./);
    expect(saida).toContain('- Nenhuma compra registrada.');
    expect(dynamo.itens.at(-1)).toMatchObject({ teto: 30_000 });
  });

  it('sem --teto, deixa o padrão para a API', async () => {
    const { pedidos } = await runCli();
    expect(pedidos[1]).toMatchObject({ url: `${URL_DA_API}/tarefas`, corpo: '{}' });
  });

  it.each<[string, ResultadoDoPedido, string]>([
    ['rede', { ok: false, motivo: 'rede' }, 'A conexão com a API falhou.'],
    ['401', buildResposta(401, buildErro('nao_autenticado', 'token', 'x')), 'não aceitou o seu'],
    ['503', buildResposta(503, buildErro('indisponivel', 'tabela', 'Tente já.')), 'Tente já.'],
    ['formato', buildResposta(201, {}), 'fora do formato esperado (status 201)'],
  ])('para sem repetir o pedido na falha de %s', async (_, criacao, mensagem) => {
    const { codigo, saida, pedidos, terminal } = await runCli({ criacao });
    expect(codigo).toBe(1);
    expect(saida).toContain(mensagem);
    expect(pedidos).toHaveLength(2);
    expect(terminal.aberto).toBe(0);
  });
});

describe('conversa', () => {
  it('mostra a resposta, a compra e o resumo, sem expor o token', async () => {
    const { codigo, saida, pedidos, token, terminal } = await runCli({
      linhas: ['', '  Roteiro em Salvador  ', 'SAIR', 'nunca enviada'],
      mensagens: [
        buildResposta(200, {
          resposta: '\u001b[2JDia 1\nPelourinho',
          resumo: RESUMO_COM_COMPRA,
        }),
      ],
      resumo: buildResposta(200, RESUMO_COM_COMPRA),
    });
    expect(codigo).toBe(0);
    expect(saida).toContain('Agente:\n│ Dia 1\n│ Pelourinho');
    for (const linha of LINHAS_DA_COMPRA) {
      expect(saida.split(linha)).toHaveLength(3);
    }
    const [mensagem, ...outras] = listMensagens(pedidos);
    expect(outras).toEqual([]);
    expect(mensagem).toMatchObject({
      metodo: 'POST',
      url: `${URL_DA_API}/tarefas/${TAREFA}/mensagens`,
      corpo: JSON.stringify({ pergunta: 'Roteiro em Salvador' }),
      cabecalhos: { Authorization: `Bearer ${token}` },
      prazoMs: 360_000,
    });
    expect(listLeituras(pedidos)).toHaveLength(1);
    expect(saida).not.toContain(token);
    expect(saida).not.toContain('token-ignorado');
    expect(pedidos.map(({ url }) => url).join()).not.toContain(token);
    expect(terminal).toEqual({ aberto: 1, fechado: 1 });
  });

  it('busca o resumo quando ele não vem na resposta', async () => {
    const { pedidos, saida } = await runCli({
      linhas: ['oi'],
      mensagens: [buildResposta(200, { resposta: 'Olá', resumo: null })],
      resumo: buildResposta(200, RESUMO_COM_COMPRA),
    });
    expect(listLeituras(pedidos)).toHaveLength(2);
    expect(saida).toContain('│ Olá');
  });

  it('mostra o erro do agente com o resumo e continua', async () => {
    const erro = buildErro('agente', 'falha_no_turno', 'O agente parou no meio.') as object;
    const { codigo, saida, pedidos } = await runCli({
      linhas: ['um', 'dois', 'três'],
      mensagens: [
        buildResposta(502, { ...erro, resumo: RESUMO_COM_COMPRA }),
        buildResposta(502, { ...erro, resumo: null }),
        buildResposta(200, { resposta: 'Pronto', resumo: RESUMO_COM_COMPRA }),
      ],
    });
    expect(codigo).toBe(0);
    expect(saida).toContain(
      `O agente parou no meio.\nResumo da tarefa:\n${LINHAS_DA_COMPRA[0] ?? ''}`,
    );
    expect(saida).toContain('O agente parou no meio.\nPode ter havido compra');
    expect(saida).toContain('│ Pronto');
    expect(listMensagens(pedidos)).toHaveLength(3);
    expect(listLeituras(pedidos)).toHaveLength(2);
  });

  it.each<[string, ResultadoDoPedido]>([
    ['rede', { ok: false, motivo: 'rede' }],
    ['prazo', { ok: false, motivo: 'prazo' }],
    ['tamanho', { ok: false, motivo: 'tamanho' }],
    ['500', buildResposta(500, buildErro('indisponivel', 'interno', 'Falha interna da API.'))],
    ['504 sem corpo', buildResposta(504, undefined)],
    [
      'agente fora do ar, mesmo com resumo',
      buildResposta(502, {
        ...(buildErro('agente', 'fora_do_ar', 'Caiu.') as object),
        resumo: RESUMO_VAZIO,
      }),
    ],
    ['408 de um intermediário', buildResposta(408, undefined)],
    [
      'prazo do agente, mesmo com resumo',
      buildResposta(502, {
        ...(buildErro('agente', 'prazo', 'Demorou demais.') as object),
        resumo: RESUMO_VAZIO,
      }),
    ],
    ['200 fora do formato', buildResposta(200, { texto: 'x' })],
  ])('na falha de %s avisa da compra, não reenvia e mostra o resumo', async (_, falha) => {
    const { saida, pedidos } = await runCli({
      linhas: ['oi'],
      mensagens: [falha],
      resumo: buildResposta(200, RESUMO_COM_COMPRA),
    });
    expect(listMensagens(pedidos)).toHaveLength(1);
    expect(listLeituras(pedidos)).toHaveLength(2);
    expect(saida).toContain('Pode ter havido compra');
    expect(saida).not.toContain('Nenhuma compra registrada');
    expect(saida).toContain(LINHAS_DA_COMPRA[0]);
  });

  it('avisa que a conversa está ocupada e não reenvia', async () => {
    const { codigo, saida, pedidos } = await runCli({
      linhas: ['oi'],
      mensagens: [
        buildResposta(
          409,
          buildErro('agente', 'turno_em_andamento', 'Espere a resposta anterior.'),
        ),
      ],
    });
    expect(codigo).toBe(0);
    expect(saida).toContain('Espere a resposta anterior.');
    expect(saida).not.toContain('Pode ter havido compra');
    expect(listMensagens(pedidos)).toHaveLength(1);
  });

  it('limpa as mensagens de erro da API', async () => {
    const { saida } = await runCli({
      linhas: ['um', 'dois'],
      mensagens: [
        buildResposta(409, buildErro('agente', 'turno_em_andamento', '\u001b[2JOcupada\nFalsa')),
        buildResposta(502, {
          ...(buildErro('agente', 'falha_no_turno', '\u001b[2JParou\nFalsa') as object),
          resumo: RESUMO_VAZIO,
        }),
      ],
    });
    expect(saida).toContain('Ocupada Falsa');
    expect(saida).toContain('Parou Falsa');
    expect(saida).not.toContain('\u001b');
  });

  it('para no 401 e manda entrar de novo', async () => {
    const recusa = buildResposta(401, buildErro('nao_autenticado', 'token', 'x'));
    const naMensagem = await runCli({ linhas: ['oi', 'outra'], mensagens: [recusa] });
    expect(naMensagem.codigo).toBe(1);
    expect(naMensagem.saida).toContain('vence 1 hora depois');
    expect(naMensagem.saida).toContain('rode o comando de novo');
    expect(listMensagens(naMensagem.pedidos)).toHaveLength(1);
    expect(naMensagem.terminal.fechado).toBe(1);
    const noResumo = await runCli({ resumo: recusa });
    expect(noResumo.codigo).toBe(1);
    expect(noResumo.saida).toContain('rode o comando de novo');
  });

  it('não envia pergunta acima de 2000 caracteres', async () => {
    const { saida, pedidos } = await runCli({ linhas: ['a'.repeat(2001)] });
    expect(listMensagens(pedidos)).toEqual([]);
    expect(saida).toContain('até 2000 caracteres');
  });

  it('com Ctrl+C durante a resposta, avisa e mostra o resumo final', async () => {
    const interrupcao = new AbortController();
    const { codigo, saida, pedidos } = await runCli({
      interrupcao,
      linhas: ['oi', 'outra'],
      mensagens: [
        (pedido) => {
          interrupcao.abort();
          return Promise.resolve(
            pedido.interrupcao?.aborted === true
              ? { ok: false, motivo: 'interrompido' }
              : buildResposta(200, {}),
          );
        },
      ],
      resumo: buildResposta(200, RESUMO_COM_COMPRA),
    });
    expect(codigo).toBe(0);
    expect(saida).toContain('A conversa foi encerrada antes da resposta. Pode ter havido compra');
    expect(saida).toContain(LINHAS_DA_COMPRA[0]);
    expect(listMensagens(pedidos)).toHaveLength(1);
    expect(listLeituras(pedidos)).toHaveLength(1);
    expect(listLeituras(pedidos)[0]?.interrupcao).toBeUndefined();
  });
});
