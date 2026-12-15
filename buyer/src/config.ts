import { getAddress, isAddress } from 'viem';
import { z } from 'zod';

export const REGIAO = 'us-east-1';
export const ALIAS_DA_CHAVE = 'alias/agentic-payments-buyer';
export const NOME_DA_ROLE = 'AgenticPayments-Pagamento';
export const NOME_DA_TABELA = 'AgenticPayments-Orcamento';

const SELLER_PADRAO = 'http://localhost:3000';
export const RPC_PADRAO = 'https://sepolia.base.org';
const ENDERECO_NULO = /^0x0{40}$/;
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);
const ERRO_RPC_URL =
  'BASE_SEPOLIA_RPC_URL precisa ser uma URL https, sem usuário, senha ou fragmento.';
const ERRO_SELLER_URL =
  'SELLER_URL precisa ser uma URL https, ou http só para localhost, sem caminho, usuário, senha, query ou fragmento.';

function tratarVazioComoAusente(valor: unknown): unknown {
  return valor === '' ? undefined : valor;
}

function isSellerUrlSegura(valor: string): boolean {
  const url = new URL(valor);
  const protocoloAceito =
    url.protocol === 'https:' || (url.protocol === 'http:' && HOSTS_LOCAIS.has(url.hostname));
  return (
    protocoloAceito &&
    url.pathname === '/' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === ''
  );
}

function isRpcUrlSegura(valor: string): boolean {
  const url = new URL(valor);
  return url.protocol === 'https:' && url.username === '' && url.password === '' && url.hash === '';
}

export interface Config {
  payTo: `0x${string}`;
  sellerUrl: string;
  rpcUrl: string;
}

export type ResultadoConfig = { ok: true; config: Config } | { ok: false; erros: string[] };

const schema = z.object({
  SELLER_PAY_TO: z
    .string({ error: 'SELLER_PAY_TO é obrigatório.' })
    .regex(/^0x[0-9a-fA-F]{40}$/, {
      error: 'SELLER_PAY_TO precisa ser um endereço EVM (0x + 40 hexadecimais).',
      abort: true,
    })
    .refine((valor) => !ENDERECO_NULO.test(valor), 'SELLER_PAY_TO não pode ser o endereço nulo.')
    .refine(
      (valor) => isAddress(valor, { strict: true }),
      'SELLER_PAY_TO tem checksum EIP-55 inválido; use o endereço com checksum ou todo em minúsculas.',
    ),
  SELLER_URL: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https?$/, error: ERRO_SELLER_URL, abort: true })
      .refine(isSellerUrlSegura, ERRO_SELLER_URL)
      .default(SELLER_PADRAO),
  ),
  BASE_SEPOLIA_RPC_URL: z.preprocess(
    tratarVazioComoAusente,
    z
      .url({ protocol: /^https$/, error: ERRO_RPC_URL, abort: true })
      .refine(isRpcUrlSegura, ERRO_RPC_URL)
      .default(RPC_PADRAO),
  ),
});

export function loadConfig(env: Record<string, string | undefined>): ResultadoConfig {
  const resultado = schema.safeParse(env);
  if (!resultado.success) {
    return { ok: false, erros: resultado.error.issues.map((issue) => issue.message) };
  }
  const emLambda = (env.AWS_LAMBDA_FUNCTION_NAME ?? '').trim() !== '';
  if (emLambda && (env.SELLER_URL ?? '').trim() === '') {
    return { ok: false, erros: ['SELLER_URL é obrigatório na AWS Lambda.'] };
  }
  return {
    ok: true,
    config: {
      payTo: getAddress(resultado.data.SELLER_PAY_TO),
      sellerUrl: new URL(resultado.data.SELLER_URL).origin,
      rpcUrl: resultado.data.BASE_SEPOLIA_RPC_URL,
    },
  };
}
