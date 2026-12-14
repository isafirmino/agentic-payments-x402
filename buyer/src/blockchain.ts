import {
  createPublicClient,
  decodeEventLog,
  http,
  isAddressEqual,
  parseAbi,
  parseAbiItem,
} from 'viem';
import type { Transport } from 'viem';
import { baseSepolia } from 'viem/chains';
import { ATIVO_USDC } from './validate-oferta.js';

export const FAIXA_MAXIMA_DE_BLOCOS = 200n;
export const FAIXAS_MAXIMAS_POR_BUSCA = 20;
export const FOLGA_DA_JANELA_SEGUNDOS = 30;

const AMOSTRA_DE_BLOCOS = 10_000n;
const HASH = /^0x[0-9a-f]{64}$/;
const NOME_DE_ERRO = /^\w{1,64}$/;
const ABI_DO_ESTADO = parseAbi([
  'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
]);
const EVENTO_DE_USO = parseAbiItem(
  'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
);

export interface LogBruto {
  address: string;
  data: `0x${string}`;
  topics: readonly `0x${string}`[];
  transactionHash?: string | null;
}

export interface ClienteRpc {
  readAuthorizationState(
    carteira: `0x${string}`,
    nonce: `0x${string}`,
    bloco?: bigint,
  ): Promise<unknown>;
  getTransactionReceipt(hash: `0x${string}`): Promise<{ status: string; logs: LogBruto[] }>;
  getLogsDaAutorizacao(
    carteira: `0x${string}`,
    nonce: `0x${string}`,
    de: bigint,
    ate: bigint,
  ): Promise<LogBruto[]>;
  getBlock(numero?: bigint): Promise<{ number: bigint; timestamp: bigint }>;
}

export type ResultadoConsulta<T> =
  { ok: true; valor: T } | { ok: false; erro: string; indisponivel: boolean };

export interface PedidoDeHash {
  carteira: `0x${string}`;
  nonce: `0x${string}`;
  desde: number;
  ate: number;
  candidato?: string;
}

export type UsoAposVencimento = 'usada' | 'nao_usada' | 'no_prazo';

export interface ConsultaBlockchain {
  getUsoAposVencimento(
    carteira: `0x${string}`,
    nonce: `0x${string}`,
    liberavelApos: number,
  ): Promise<ResultadoConsulta<UsoAposVencimento>>;
  isAutorizacaoUsada(
    carteira: `0x${string}`,
    nonce: `0x${string}`,
  ): Promise<ResultadoConsulta<boolean>>;
  getHashDaAutorizacao(pedido: PedidoDeHash): Promise<ResultadoConsulta<`0x${string}` | undefined>>;
}

function buildFalha<T>(erro: unknown): ResultadoConsulta<T> {
  const nome = erro instanceof Error && NOME_DE_ERRO.test(erro.name) ? erro.name : 'desconhecida';
  return { ok: false, erro: `Falha ao consultar a Base Sepolia (${nome}).`, indisponivel: true };
}

function isLogDaAutorizacao(log: LogBruto, carteira: `0x${string}`, nonce: `0x${string}`): boolean {
  if (!isAddressEqual(log.address as `0x${string}`, ATIVO_USDC)) {
    return false;
  }
  try {
    const { args } = decodeEventLog({
      abi: [EVENTO_DE_USO],
      data: log.data,
      topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
    });
    return (
      isAddressEqual(args.authorizer, carteira) && args.nonce.toLowerCase() === nonce.toLowerCase()
    );
  } catch {
    return false;
  }
}

async function verifyCandidato(
  rpc: ClienteRpc,
  candidato: string,
  carteira: `0x${string}`,
  nonce: `0x${string}`,
): Promise<`0x${string}` | undefined> {
  const hash = candidato.toLowerCase();
  if (!HASH.test(hash)) {
    return undefined;
  }
  try {
    const recibo = await rpc.getTransactionReceipt(hash as `0x${string}`);
    const valido =
      recibo.status === 'success' &&
      recibo.logs.some((log) => isLogDaAutorizacao(log, carteira, nonce));
    return valido ? (hash as `0x${string}`) : undefined;
  } catch {
    return undefined;
  }
}

interface Bloco {
  number: bigint;
  timestamp: bigint;
}

async function bracketInstante(
  rpc: ClienteRpc,
  ultimo: Bloco,
  palpite: bigint,
  instante: number,
): Promise<{ antes: Bloco; depois: Bloco }> {
  let antes: Bloco = { number: 0n, timestamp: 0n };
  let depois: Bloco = ultimo;
  let proximo = palpite;
  for (let passo = 0; ; passo += 1) {
    const distancia = depois.number - antes.number;
    if (
      Number(ultimo.timestamp) <= instante ||
      distancia <= 1n ||
      Number(depois.timestamp - antes.timestamp) <= FOLGA_DA_JANELA_SEGUNDOS
    ) {
      return { antes, depois };
    }
    const limitado =
      proximo <= antes.number
        ? antes.number + 1n
        : proximo >= depois.number
          ? depois.number - 1n
          : proximo;
    const bloco = await rpc.getBlock(limitado);
    if (Number(bloco.timestamp) <= instante) {
      antes = bloco;
    } else {
      depois = bloco;
    }
    const fracao =
      (instante - Number(antes.timestamp)) / Number(depois.timestamp - antes.timestamp || 1n);
    proximo =
      passo % 2 === 0
        ? antes.number + BigInt(Math.floor(fracao * Number(depois.number - antes.number)))
        : (antes.number + depois.number) / 2n;
  }
}

async function estimateBlocos(
  rpc: ClienteRpc,
  desde: number,
  ate: number,
): Promise<{ inicio: bigint; fim: bigint }> {
  const ultimo = await rpc.getBlock();
  const amostra = await rpc.getBlock(ultimo.number - AMOSTRA_DE_BLOCOS);
  const segundosPorBloco = Number(ultimo.timestamp - amostra.timestamp) / Number(AMOSTRA_DE_BLOCOS);
  const palpite = (instante: number): bigint =>
    ultimo.number - BigInt(Math.ceil((Number(ultimo.timestamp) - instante) / segundosPorBloco));
  const alvoInicial = desde - FOLGA_DA_JANELA_SEGUNDOS;
  const alvoFinal = ate + FOLGA_DA_JANELA_SEGUNDOS;
  const inicio = await bracketInstante(rpc, ultimo, palpite(alvoInicial), alvoInicial);
  const fim = await bracketInstante(rpc, ultimo, palpite(alvoFinal), alvoFinal);
  return { inicio: inicio.antes.number, fim: fim.depois.number };
}

export function createConsultaBlockchain(rpc: ClienteRpc): ConsultaBlockchain {
  return {
    async getUsoAposVencimento(carteira, nonce, liberavelApos) {
      try {
        const ultimo = await rpc.getBlock();
        if (Number(ultimo.timestamp) <= liberavelApos) {
          return { ok: true, valor: 'no_prazo' };
        }
        const usada = await rpc.readAuthorizationState(carteira, nonce, ultimo.number);
        if (typeof usada !== 'boolean') {
          return buildFalha(undefined);
        }
        return { ok: true, valor: usada ? 'usada' : 'nao_usada' };
      } catch (erro) {
        return buildFalha(erro);
      }
    },

    async isAutorizacaoUsada(carteira, nonce) {
      try {
        const usada = await rpc.readAuthorizationState(carteira, nonce);
        return typeof usada === 'boolean' ? { ok: true, valor: usada } : buildFalha(undefined);
      } catch (erro) {
        return buildFalha(erro);
      }
    },

    async getHashDaAutorizacao({ carteira, nonce, desde, ate, candidato }) {
      if (candidato !== undefined) {
        const verificado = await verifyCandidato(rpc, candidato, carteira, nonce);
        if (verificado !== undefined) {
          return { ok: true, valor: verificado };
        }
      }
      try {
        const { inicio, fim } = await estimateBlocos(rpc, desde, ate);
        const faixas = Number((fim - inicio) / FAIXA_MAXIMA_DE_BLOCOS) + 1;
        if (fim < inicio || faixas > FAIXAS_MAXIMAS_POR_BUSCA) {
          return {
            ok: false,
            erro: 'Janela da autorização fora do alcance da busca de logs.',
            indisponivel: false,
          };
        }
        for (let de = inicio; de <= fim; de += FAIXA_MAXIMA_DE_BLOCOS) {
          const ateBloco = de + FAIXA_MAXIMA_DE_BLOCOS - 1n;
          const logs = await rpc.getLogsDaAutorizacao(
            carteira,
            nonce,
            de,
            ateBloco > fim ? fim : ateBloco,
          );
          const log = logs.find((item) => isLogDaAutorizacao(item, carteira, nonce));
          const hash = log?.transactionHash?.toLowerCase();
          if (hash !== undefined && HASH.test(hash)) {
            return { ok: true, valor: hash as `0x${string}` };
          }
        }
        return { ok: true, valor: undefined };
      } catch (erro) {
        return buildFalha(erro);
      }
    },
  };
}

export function createTransporteHttp(rpcUrl: string): Transport {
  return http(rpcUrl, { timeout: 10_000, retryCount: 1 });
}

export function createRpcBaseSepolia(transporte: Transport): ClienteRpc {
  const cliente = createPublicClient({ chain: baseSepolia, transport: transporte });
  return {
    readAuthorizationState: (carteira, nonce, bloco) =>
      cliente.readContract({
        address: ATIVO_USDC,
        abi: ABI_DO_ESTADO,
        functionName: 'authorizationState',
        args: [carteira, nonce],
        ...(bloco === undefined ? {} : { blockNumber: bloco }),
      }),
    getTransactionReceipt: (hash) => cliente.getTransactionReceipt({ hash }),
    getLogsDaAutorizacao: (carteira, nonce, de, ate) =>
      cliente.getLogs({
        address: ATIVO_USDC,
        event: EVENTO_DE_USO,
        args: { authorizer: carteira, nonce },
        fromBlock: de,
        toBlock: ate,
      }),
    getBlock: async (numero) => {
      const bloco =
        numero === undefined
          ? await cliente.getBlock()
          : await cliente.getBlock({ blockNumber: numero });
      return { number: bloco.number, timestamp: bloco.timestamp };
    },
  };
}
