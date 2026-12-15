import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { cleanLinha, cleanTexto } from '../../src/cli/clean-texto.js';
import { loadConfigDaCli } from '../../src/cli/config.js';
import { formatResposta, formatResumo } from '../../src/cli/format-resumo.js';
import { parseArgumentos } from '../../src/cli/parse-argumentos.js';
import { openTerminal } from '../../src/cli/terminal.js';
import { TAREFA } from '../apoio.js';
import { ENV, URL_DA_API, URL_DE_LOGIN } from './apoio.js';

describe('parseArgumentos', () => {
  it('aceita o teto ou nenhum argumento', () => {
    expect(parseArgumentos([])).toEqual({ ok: true });
    expect(parseArgumentos(['--teto', '0,05'])).toEqual({ ok: true, teto: '0,05' });
    expect(parseArgumentos(['--teto=0'])).toEqual({ ok: true, teto: '0' });
  });

  it.each([[['--teto']], [['--outro', '1']], [['0,05']], [['--teto', '-1']]])(
    'mostra o uso para %j',
    (argumentos) => {
      expect(parseArgumentos(argumentos)).toEqual({
        ok: false,
        erro: 'Uso: npm run conversar -- [--teto 0,05]',
      });
    },
  );
});

describe('loadConfigDaCli', () => {
  it('usa a API local por padrão', () => {
    const esperado = {
      ok: true,
      config: {
        urlDeLogin: URL_DE_LOGIN,
        clientId: ENV.COGNITO_CLIENT_ID,
        urlDaApi: URL_DA_API,
      },
    };
    expect(loadConfigDaCli(ENV)).toEqual(esperado);
    expect(loadConfigDaCli({ ...ENV, API_URL: '' })).toEqual(esperado);
  });

  it('diz quais variáveis faltam', () => {
    expect(loadConfigDaCli({})).toEqual({
      ok: false,
      erros: ['COGNITO_URL_DE_LOGIN é obrigatório.', 'COGNITO_CLIENT_ID é obrigatório.'],
    });
  });

  it.each([
    ['exemplo.auth.us-east-1.amazoncognito.com'],
    ['http://exemplo.com'],
    ['http://localhost:9000'],
    [`${URL_DE_LOGIN}/login`],
    ['https://eu:senha@exemplo.com'],
  ])('recusa COGNITO_URL_DE_LOGIN %s', (valor) => {
    const resultado = loadConfigDaCli({ ...ENV, COGNITO_URL_DE_LOGIN: valor });
    expect(resultado.ok ? [] : resultado.erros).toEqual([
      expect.stringContaining('COGNITO_URL_DE_LOGIN precisa ser a URL https completa'),
    ]);
  });

  it('aceita http só na própria máquina em API_URL', () => {
    expect(loadConfigDaCli({ ...ENV, API_URL: 'http://localhost:3002/' })).toMatchObject({
      config: { urlDaApi: 'http://localhost:3002' },
    });
    expect(loadConfigDaCli({ ...ENV, API_URL: 'https://api.exemplo.com' }).ok).toBe(true);
    expect(loadConfigDaCli({ ...ENV, API_URL: 'http://api.exemplo.com' }).ok).toBe(false);
  });
});

describe('cleanTexto', () => {
  it('tira controles e mantém quebras de linha e acentos', () => {
    expect(cleanTexto('\u001b[31mOlá\u001b[0m\r\n\u0007Salvador\b\u009b2J\u202e!\tfim')).toBe(
      'Olá\nSalvador! fim',
    );
    expect(cleanTexto('\u001b]0;titulo\u0007texto\rsobrescrito')).toBe('texto\nsobrescrito');
  });

  it('limita o tamanho', () => {
    expect(cleanTexto('a'.repeat(30_000))).toHaveLength(20_000 + '… (texto cortado)'.length);
    expect(cleanLinha(`um\ndois ${'a'.repeat(400)}`)).toMatch(/^um dois a+… \(texto cortado\)$/);
  });
});

describe('formatResumo', () => {
  it('limpa os textos e só monta o link com hash válido', () => {
    const texto = formatResumo({
      tarefaId: TAREFA,
      teto: 50_000n,
      disponivel: 0n,
      reservado: 50_000n,
      gastoConfirmado: 0n,
      compras: [
        { rota: 'agenda\n- falsa', valor: 50_000n, estado: '\u001b[2Jincerta', hash: '0x12/../x' },
      ],
      avisos: ['um\naviso'],
    });
    expect(texto).toBe(
      [
        'Resumo da tarefa:',
        '- agenda - falsa: 0,05 USDC, incerta',
        'Teto 0,05 USDC: 0,00 gasto confirmado, 0,05 reservado, 0,00 disponível.',
        'Aviso: um aviso',
      ].join('\n'),
    );
  });
});

describe('formatResposta', () => {
  it('quebra entre palavras', () => {
    expect(formatResposta('um dois três quatro', 20)).toBe('Agente:\n│ um dois três \n│ quatro');
  });

  it.each([
    ['espaços', `x${' '.repeat(79)}Teto 0,05 USDC: 0,00 gasto confirmado`],
    ['palavra longa', 'a'.repeat(300)],
    ['emoji', '🚤'.repeat(100)],
    ['ideogramas', '船'.repeat(100)],
  ])('com %s, nenhuma linha passa da largura nem perde a margem', (_caso, texto) => {
    const [titulo, ...linhas] = formatResposta(texto, 80).split('\n');
    expect(titulo).toBe('Agente:');
    expect(linhas.length).toBeGreaterThan(1);
    expect(linhas.map((linha) => linha.slice(2)).join('')).toBe(texto);
    for (const linha of linhas) {
      const colunas = Array.from(linha).reduce(
        (total, item) => total + (item > '\u2fff' ? 2 : 1),
        0,
      );
      expect(linha.startsWith('│ ')).toBe(true);
      expect(colunas).toBeLessThanOrEqual(80);
    }
  });
});

describe('openTerminal', () => {
  function openTeste({ interativo = false } = {}) {
    const entrada = new PassThrough();
    const sinais = new EventEmitter();
    const forcarSaida = vi.fn();
    const saida = Object.assign(new PassThrough(), { isTTY: interativo, columns: 80 });
    const terminal = openTerminal({ entrada, saida, sinais, interativo, forcarSaida });
    const readSaida = (): string => String(saida.read() ?? '');
    return { entrada, sinais, forcarSaida, terminal, readSaida };
  }

  it('entrega as linhas em ordem e termina no fim da entrada', async () => {
    const { entrada, terminal } = openTeste();
    entrada.end('primeira\nsegunda\n');
    expect(await terminal.lerLinha()).toBe('primeira');
    expect(await terminal.lerLinha()).toBe('segunda');
    expect(await terminal.lerLinha()).toBeUndefined();
    expect(await terminal.lerLinha()).toBeUndefined();
    terminal.fechar();
  });

  it('interativo, descarta com aviso o que chega fora do prompt', async () => {
    const { entrada, terminal, readSaida } = openTeste({ interativo: true });
    const primeira = terminal.lerLinha();
    entrada.write('compra\r');
    expect(await primeira).toBe('compra');
    entrada.write('compra de novo\r');
    await new Promise(setImmediate);
    readSaida();
    const segunda = terminal.lerLinha();
    expect(readSaida()).toContain('durante a espera não foi enviado');
    entrada.write('outra\r');
    expect(await segunda).toBe('outra');
    void terminal.lerLinha();
    expect(readSaida()).not.toContain('durante a espera');
    terminal.fechar();
  });

  it('interativo, trata o Ctrl+C lido do terminal', async () => {
    const { entrada, forcarSaida, terminal } = openTeste({ interativo: true });
    const espera = terminal.lerLinha();
    entrada.write('\u0003');
    expect(await espera).toBeUndefined();
    expect(terminal.interrupcao.aborted).toBe(true);
    entrada.write('\u0003');
    await new Promise(setImmediate);
    expect(forcarSaida).toHaveBeenCalledOnce();
    terminal.fechar();
  });

  it('encerra a espera no primeiro Ctrl+C e força a saída no segundo', async () => {
    const { sinais, forcarSaida, terminal } = openTeste();
    const espera = terminal.lerLinha();
    sinais.emit('SIGINT');
    expect(await espera).toBeUndefined();
    expect(terminal.interrupcao.aborted).toBe(true);
    expect(await terminal.lerLinha()).toBeUndefined();
    expect(forcarSaida).not.toHaveBeenCalled();
    sinais.emit('SIGINT');
    expect(forcarSaida).toHaveBeenCalledOnce();
    terminal.fechar();
    expect(sinais.listenerCount('SIGINT')).toBe(0);
  });
});
