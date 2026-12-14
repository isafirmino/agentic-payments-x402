import {
  custom,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  parseAbi,
  parseAbiItem,
} from 'viem';
import { describe, expect, it } from 'vitest';
import {
  FAIXA_MAXIMA_DE_BLOCOS,
  createConsultaBlockchain,
  createRpcBaseSepolia,
  createTransporteHttp,
} from '../src/blockchain.js';
import type { ClienteRpc, LogBruto } from '../src/blockchain.js';
import { ATIVO_USDC } from '../src/validate-oferta.js';

const CARTEIRA = '0x7B80A5eFAcc0856e673BA262EA07F93adA14120B';
const NONCE = `0x${'f0'.repeat(32)}` as const;
const OUTRO_NONCE = `0x${'0a'.repeat(32)}` as const;
const HASH = `0x${'c6'.repeat(32)}` as const;
const EVENTO = parseAbiItem(
  'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
);
const ULTIMO_BLOCO = 1_000_000n;
const ULTIMO_INSTANTE = 2_000_000;

function buildLog(nonce: `0x${string}` = NONCE, endereco: string = ATIVO_USDC): LogBruto {
  return {
    address: endereco,
    data: '0x',
    topics: encodeEventTopics({
      abi: [EVENTO],
      args: { authorizer: CARTEIRA, nonce },
    }) as `0x${string}`[],
    transactionHash: HASH,
  };
}

interface RpcFalso extends ClienteRpc {
  faixas: [bigint, bigint][];
  logs: LogBruto[];
  recibo: { status: string; logs: LogBruto[] } | Error;
  estado: unknown;
  blocosLidos: (bigint | undefined)[];
  blocosDoEstado: (bigint | undefined)[];
}

function createRpcFalso(): RpcFalso {
  const falso: RpcFalso = {
    faixas: [],
    logs: [],
    recibo: new Error('sem recibo'),
    estado: true,
    blocosLidos: [],
    blocosDoEstado: [],
    readAuthorizationState: (_carteira, _nonce, bloco) => {
      falso.blocosDoEstado.push(bloco);
      return falso.estado instanceof Error
        ? Promise.reject(falso.estado)
        : Promise.resolve(falso.estado);
    },
    getTransactionReceipt: () =>
      falso.recibo instanceof Error ? Promise.reject(falso.recibo) : Promise.resolve(falso.recibo),
    getLogsDaAutorizacao: (_carteira, _nonce, de, ate) => {
      falso.faixas.push([de, ate]);
      return Promise.resolve(falso.logs);
    },
    getBlock: (numero) => {
      falso.blocosLidos.push(numero);
      return Promise.resolve(
        numero === undefined
          ? { number: ULTIMO_BLOCO, timestamp: BigInt(ULTIMO_INSTANTE) }
          : { number: numero, timestamp: BigInt(ULTIMO_INSTANTE) - (ULTIMO_BLOCO - numero) * 2n },
      );
    },
  };
  return falso;
}

const JANELA = {
  carteira: CARTEIRA,
  nonce: NONCE,
  desde: ULTIMO_INSTANTE - 600,
  ate: ULTIMO_INSTANTE - 300,
} as const;

describe('isAutorizacaoUsada', () => {
  it.each([true, false])('devolve o estado %s lido do contrato', async (usada) => {
    const rpc = createRpcFalso();
    rpc.estado = usada;
    expect(await createConsultaBlockchain(rpc).isAutorizacaoUsada(CARTEIRA, NONCE)).toEqual({
      ok: true,
      valor: usada,
    });
  });

  it('trata resposta que não é booleana como falha', async () => {
    const rpc = createRpcFalso();
    rpc.estado = '0x01';
    expect(await createConsultaBlockchain(rpc).isAutorizacaoUsada(CARTEIRA, NONCE)).toEqual({
      ok: false,
      erro: 'Falha ao consultar a Base Sepolia (desconhecida).',
      indisponivel: true,
    });
  });

  it('devolve falha com só o nome do erro, sem a mensagem do nó', async () => {
    const rpc = createRpcFalso();
    const erro = new Error('https://rpc.exemplo/v2/chave-secreta caiu');
    erro.name = 'HttpRequestError';
    rpc.estado = erro;
    const resultado = await createConsultaBlockchain(rpc).isAutorizacaoUsada(CARTEIRA, NONCE);
    expect(resultado).toEqual({
      ok: false,
      erro: 'Falha ao consultar a Base Sepolia (HttpRequestError).',
      indisponivel: true,
    });
  });

  it('não repete um nome de erro estranho', async () => {
    const rpc = createRpcFalso();
    const erro = new Error('x');
    erro.name = 'nome com espaço e chave';
    rpc.estado = erro;
    const resultado = await createConsultaBlockchain(rpc).isAutorizacaoUsada(CARTEIRA, NONCE);
    expect(!resultado.ok && resultado.erro).toBe(
      'Falha ao consultar a Base Sepolia (desconhecida).',
    );
  });
});

describe('getUsoAposVencimento', () => {
  it('não decide nada enquanto o último bloco não passou do prazo', async () => {
    const rpc = createRpcFalso();
    expect(
      await createConsultaBlockchain(rpc).getUsoAposVencimento(CARTEIRA, NONCE, ULTIMO_INSTANTE),
    ).toEqual({ ok: true, valor: 'no_prazo' });
    expect(rpc.blocosDoEstado).toEqual([]);
  });

  it.each<[boolean, string]>([
    [true, 'usada'],
    [false, 'nao_usada'],
  ])('lê o estado no próprio bloco que passou do prazo (%s)', async (usada, esperado) => {
    const rpc = createRpcFalso();
    rpc.estado = usada;
    expect(
      await createConsultaBlockchain(rpc).getUsoAposVencimento(
        CARTEIRA,
        NONCE,
        ULTIMO_INSTANTE - 1,
      ),
    ).toEqual({ ok: true, valor: esperado });
    expect(rpc.blocosDoEstado).toEqual([ULTIMO_BLOCO]);
  });

  it('trata resposta que não é booleana e erro do nó como falha', async () => {
    const rpc = createRpcFalso();
    rpc.estado = '0x01';
    const consulta = createConsultaBlockchain(rpc);
    expect((await consulta.getUsoAposVencimento(CARTEIRA, NONCE, 0)).ok).toBe(false);
    rpc.estado = new TypeError('x');
    expect(await consulta.getUsoAposVencimento(CARTEIRA, NONCE, 0)).toEqual({
      ok: false,
      erro: 'Falha ao consultar a Base Sepolia (TypeError).',
      indisponivel: true,
    });
  });
});

describe('getHashDaAutorizacao', () => {
  it('aceita o candidato quando o recibo tem o log da autorização no contrato USDC', async () => {
    const rpc = createRpcFalso();
    rpc.recibo = { status: 'success', logs: [buildLog()] };
    expect(
      await createConsultaBlockchain(rpc).getHashDaAutorizacao({
        ...JANELA,
        candidato: HASH.toUpperCase().replace('0X', '0x'),
      }),
    ).toEqual({ ok: true, valor: HASH });
    expect(rpc.faixas).toEqual([]);
  });

  it.each<[string, { status: string; logs: LogBruto[] } | Error]>([
    ['recibo revertido', { status: 'reverted', logs: [buildLog()] }],
    ['log de outro nonce', { status: 'success', logs: [buildLog(OUTRO_NONCE)] }],
    ['log de outro contrato', { status: 'success', logs: [buildLog(NONCE, CARTEIRA)] }],
    ['log de outro evento', { status: 'success', logs: [{ ...buildLog(), topics: [HASH] }] }],
    ['recibo inexistente', new Error('TransactionReceiptNotFoundError')],
  ])('ignora o candidato com %s e busca nos logs', async (_caso, recibo) => {
    const rpc = createRpcFalso();
    rpc.recibo = recibo;
    rpc.logs = [buildLog()];
    expect(
      await createConsultaBlockchain(rpc).getHashDaAutorizacao({ ...JANELA, candidato: HASH }),
    ).toEqual({
      ok: true,
      valor: HASH,
    });
    expect(rpc.faixas.length).toBeGreaterThan(0);
  });

  it('ignora candidato fora do formato de hash', async () => {
    const rpc = createRpcFalso();
    await createConsultaBlockchain(rpc).getHashDaAutorizacao({ ...JANELA, candidato: 'abc' });
    expect(rpc.faixas.length).toBeGreaterThan(0);
  });

  it('busca em faixas de até 200 blocos cobrindo a janela com folga', async () => {
    const rpc = createRpcFalso();
    expect(await createConsultaBlockchain(rpc).getHashDaAutorizacao(JANELA)).toEqual({
      ok: true,
      valor: undefined,
    });
    const inicio = rpc.faixas[0]?.[0] ?? 0n;
    const fim = rpc.faixas.at(-1)?.[1] ?? 0n;
    expect(inicio).toBe(ULTIMO_BLOCO - 315n);
    expect(fim).toBe(ULTIMO_BLOCO - 134n);
    for (const [de, ate] of rpc.faixas) {
      expect(ate - de + 1n).toBeLessThanOrEqual(FAIXA_MAXIMA_DE_BLOCOS);
    }
  });

  it('não passa do último bloco', async () => {
    const rpc = createRpcFalso();
    await createConsultaBlockchain(rpc).getHashDaAutorizacao({
      ...JANELA,
      ate: ULTIMO_INSTANTE + 1000,
    });
    expect(rpc.faixas.at(-1)?.[1]).toBe(ULTIMO_BLOCO);
  });

  it('recusa janela grande demais sem consultar logs', async () => {
    const rpc = createRpcFalso();
    const resultado = await createConsultaBlockchain(rpc).getHashDaAutorizacao({
      ...JANELA,
      desde: ULTIMO_INSTANTE - 100_000,
    });
    expect(resultado).toEqual({
      ok: false,
      erro: 'Janela da autorização fora do alcance da busca de logs.',
      indisponivel: false,
    });
    expect(rpc.faixas).toEqual([]);
  });

  it('ignora logs de outro nonce ou sem hash válido', async () => {
    const rpc = createRpcFalso();
    rpc.logs = [buildLog(OUTRO_NONCE), { ...buildLog(), transactionHash: null }];
    expect(await createConsultaBlockchain(rpc).getHashDaAutorizacao(JANELA)).toEqual({
      ok: true,
      valor: undefined,
    });
  });

  it('devolve falha quando a busca de logs falha', async () => {
    const rpc = createRpcFalso();
    rpc.getLogsDaAutorizacao = () => Promise.reject(new RangeError('limite'));
    expect(await createConsultaBlockchain(rpc).getHashDaAutorizacao(JANELA)).toEqual({
      ok: false,
      erro: 'Falha ao consultar a Base Sepolia (RangeError).',
      indisponivel: true,
    });
  });
});

describe('estimativa de blocos com tempo de bloco variável', () => {
  function createRpcComMudanca(): RpcFalso {
    const rpc = createRpcFalso();
    const mudanca = ULTIMO_BLOCO - 50_000n;
    const instanteDaMudanca = ULTIMO_INSTANTE - 50_000 / 5;
    rpc.getBlock = (numero) => {
      rpc.blocosLidos.push(numero);
      if (numero === undefined) {
        return Promise.resolve({ number: ULTIMO_BLOCO, timestamp: BigInt(ULTIMO_INSTANTE) });
      }
      const segundos =
        numero >= mudanca
          ? instanteDaMudanca + Number(numero - mudanca) / 5
          : instanteDaMudanca - Number(mudanca - numero) * 2;
      return Promise.resolve({ number: numero, timestamp: BigInt(Math.floor(segundos)) });
    };
    return rpc;
  }

  it('ajusta a estimativa pelos blocos reais e cobre a janela antiga', async () => {
    const rpc = createRpcComMudanca();
    const desde = ULTIMO_INSTANTE - 50_000 / 5 - 4_000;
    const resultado = await createConsultaBlockchain(rpc).getHashDaAutorizacao({
      ...JANELA,
      desde,
      ate: desde + 300,
    });
    expect(resultado).toEqual({ ok: true, valor: undefined });
    const inicio = rpc.faixas[0]?.[0] ?? 0n;
    const fim = rpc.faixas.at(-1)?.[1] ?? 0n;
    const instante = async (numero: bigint) => Number((await rpc.getBlock(numero)).timestamp);
    expect(await instante(inicio)).toBeLessThanOrEqual(desde);
    expect(await instante(fim)).toBeGreaterThanOrEqual(desde + 300);
    expect(rpc.faixas.length).toBeLessThanOrEqual(3);
  });

  it('termina e recusa a janela quando os blocos não ajudam a localizar o instante', async () => {
    const rpc = createRpcFalso();
    rpc.getBlock = (numero) =>
      Promise.resolve({ number: numero ?? ULTIMO_BLOCO, timestamp: BigInt(ULTIMO_INSTANTE) });
    const resultado = await createConsultaBlockchain(rpc).getHashDaAutorizacao(JANELA);
    expect(resultado.ok).toBe(false);
    expect(rpc.faixas).toEqual([]);
  });
});

describe('createRpcBaseSepolia', () => {
  function createTransporteFalso(respostas: Record<string, unknown>) {
    const pedidos: { method: string; params: unknown[] }[] = [];
    const transporte = custom({
      request: ({ method, params }: { method: string; params: unknown[] }) => {
        pedidos.push({ method, params });
        return Promise.resolve(respostas[method]);
      },
    });
    return { transporte, pedidos };
  }

  it('lê authorizationState com eth_call no contrato USDC', async () => {
    const { transporte, pedidos } = createTransporteFalso({
      eth_chainId: '0x14a34',
      eth_call: encodeAbiParameters([{ type: 'bool' }], [true]),
    });
    expect(await createRpcBaseSepolia(transporte).readAuthorizationState(CARTEIRA, NONCE)).toBe(
      true,
    );
    const chamada = pedidos.find((pedido) => pedido.method === 'eth_call');
    expect(chamada?.params[0]).toEqual({
      to: ATIVO_USDC,
      data: encodeFunctionData({
        abi: parseAbi([
          'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
        ]),
        args: [CARTEIRA, NONCE],
      }),
    });
  });

  it('busca logs filtrando pelo contrato, pela carteira e pelo nonce', async () => {
    const log = {
      ...buildLog(),
      blockNumber: '0xf4240',
      blockHash: HASH,
      logIndex: '0x0',
      transactionIndex: '0x0',
      removed: false,
    };
    const { transporte, pedidos } = createTransporteFalso({ eth_getLogs: [log] });
    const logs = await createRpcBaseSepolia(transporte).getLogsDaAutorizacao(
      CARTEIRA,
      NONCE,
      10n,
      20n,
    );
    expect(logs[0]?.transactionHash).toBe(HASH);
    expect(pedidos[0]).toEqual({
      method: 'eth_getLogs',
      params: [
        {
          address: ATIVO_USDC,
          topics: encodeEventTopics({
            abi: [EVENTO],
            args: { authorizer: CARTEIRA, nonce: NONCE },
          }),
          fromBlock: '0xa',
          toBlock: '0x14',
        },
      ],
    });
  });

  it('lê o recibo e os blocos', async () => {
    const { transporte, pedidos } = createTransporteFalso({
      eth_getTransactionReceipt: { status: '0x1', logs: [buildLog()], blockNumber: '0x1' },
      eth_getBlockByNumber: { number: '0x64', timestamp: '0x6b5f0e41', transactions: [] },
    });
    const rpc = createRpcBaseSepolia(transporte);
    expect((await rpc.getTransactionReceipt(HASH)).status).toBe('success');
    expect(await rpc.getBlock()).toEqual({ number: 100n, timestamp: 0x6b5f0e41n });
    await rpc.getBlock(100n);
    expect(pedidos.map((pedido) => pedido.params[0])).toEqual([HASH, 'latest', '0x64']);
  });

  it('cria o transporte http sem fazer chamadas de rede', () => {
    expect(createTransporteHttp('https://sepolia.base.org')).toBeTypeOf('function');
  });
});
