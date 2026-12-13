import type { BeforePaymentCreationHook } from '@x402/core/client';
import type { PaymentRequirements } from '@x402/core/types';
import { getAddress, isAddress } from 'viem';

export const ESQUEMA = 'exact';
export const REDE = 'eip155:84532';
export const CHAIN_ID = 84532;
export const ATIVO_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
export const NOME_EIP712 = 'USDC';
export const VERSAO_EIP712 = '2';
export const METODO_DE_TRANSFERENCIA = 'eip3009';
export const VALOR_MAXIMO_UNIDADES = 30_000n;
export const PRAZO_MAXIMO_SEGUNDOS = 300;

const VALOR_INTEIRO_POSITIVO = /^[1-9]\d*$/;

export type MotivoDeRecusa =
  | 'esquema'
  | 'rede'
  | 'ativo'
  | 'destinatario'
  | 'valor'
  | 'prazo'
  | 'dominio'
  | 'metodo'
  | 'tipo'
  | 'origem';

export interface Recusa {
  motivo: MotivoDeRecusa;
  mensagem: string;
}

export type ResultadoValidacao = { ok: true } | { ok: false; recusa: Recusa };

export interface OfertaEsperada {
  payTo: `0x${string}`;
}

export class OfertaRecusadaError extends Error {
  readonly recusa: Recusa;

  constructor(recusa: Recusa) {
    super(recusa.mensagem);
    this.name = 'OfertaRecusadaError';
    this.recusa = recusa;
  }
}

function recusar(motivo: MotivoDeRecusa, mensagem: string): ResultadoValidacao {
  return { ok: false, recusa: { motivo, mensagem } };
}

export function isMesmoEndereco(valor: unknown, esperado: `0x${string}`): boolean {
  return (
    typeof valor === 'string' &&
    isAddress(valor, { strict: false }) &&
    getAddress(valor) === esperado
  );
}

export function isValorPermitido(valor: bigint): boolean {
  return valor > 0n && valor <= VALOR_MAXIMO_UNIDADES;
}

export function validateOferta(
  requisitos: PaymentRequirements,
  esperada: OfertaEsperada,
): ResultadoValidacao {
  const { scheme, network, asset, payTo, amount, maxTimeoutSeconds } = requisitos;
  const extra = (requisitos.extra as Record<string, unknown> | undefined) ?? {};
  if (scheme !== ESQUEMA) {
    return recusar('esquema', `Esquema recusado; só ${ESQUEMA}.`);
  }
  if (network !== REDE) {
    return recusar('rede', `Rede recusada; só ${REDE} (Base Sepolia).`);
  }
  if (!isMesmoEndereco(asset, ATIVO_USDC)) {
    return recusar('ativo', 'Ativo recusado; só o USDC da Base Sepolia.');
  }
  if (!isMesmoEndereco(payTo, getAddress(esperada.payTo))) {
    return recusar('destinatario', 'Destinatário diferente do seller esperado.');
  }
  if (
    typeof amount !== 'string' ||
    !VALOR_INTEIRO_POSITIVO.test(amount) ||
    !isValorPermitido(BigInt(amount))
  ) {
    return recusar(
      'valor',
      `Valor recusado; precisa ser um inteiro de 1 a ${String(VALOR_MAXIMO_UNIDADES)} unidades.`,
    );
  }
  if (
    !Number.isInteger(maxTimeoutSeconds) ||
    maxTimeoutSeconds <= 0 ||
    maxTimeoutSeconds > PRAZO_MAXIMO_SEGUNDOS
  ) {
    return recusar('prazo', `Prazo recusado; no máximo ${String(PRAZO_MAXIMO_SEGUNDOS)} s.`);
  }
  if (extra.name !== NOME_EIP712 || extra.version !== VERSAO_EIP712) {
    return recusar('dominio', 'Domínio EIP-712 diferente do USDC (nome USDC, versão 2).');
  }
  const metodo = extra.assetTransferMethod ?? METODO_DE_TRANSFERENCIA;
  if (metodo !== METODO_DE_TRANSFERENCIA) {
    return recusar('metodo', 'Método de transferência recusado; só EIP-3009.');
  }
  return { ok: true };
}

export function createValidacaoAntesDeAssinar(esperada: OfertaEsperada): BeforePaymentCreationHook {
  return ({ selectedRequirements }) => {
    const resultado = validateOferta(selectedRequirements, esperada);
    if (!resultado.ok) {
      return Promise.reject(new OfertaRecusadaError(resultado.recusa));
    }
    return Promise.resolve(undefined);
  };
}
