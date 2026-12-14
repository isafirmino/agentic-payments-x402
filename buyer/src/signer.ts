import { SignCommand } from '@aws-sdk/client-kms';
import type { SignCommandOutput } from '@aws-sdk/client-kms';
import { secp256k1 } from '@noble/curves/secp256k1';
import type { ClientEvmSigner } from '@x402/evm';
import {
  getAddress,
  hashTypedData,
  hexToBytes,
  isHex,
  numberToHex,
  recoverAddress,
  serializeSignature,
} from 'viem';
import { getMensagemDeFalha } from './kms.js';
import {
  ATIVO_USDC,
  CHAIN_ID,
  NOME_EIP712,
  PRAZO_MAXIMO_SEGUNDOS,
  VERSAO_EIP712,
  isMesmoEndereco,
} from './validate-oferta.js';
import type { MotivoDeRecusa, Recusa } from './validate-oferta.js';

const TIPO_PRIMARIO = 'TransferWithAuthorization';
const CAMPOS_DA_AUTORIZACAO = [
  { name: 'from', type: 'address' },
  { name: 'to', type: 'address' },
  { name: 'value', type: 'uint256' },
  { name: 'validAfter', type: 'uint256' },
  { name: 'validBefore', type: 'uint256' },
  { name: 'nonce', type: 'bytes32' },
] as const;
const CHAVES_DO_DOMINIO = new Set(['name', 'version', 'chainId', 'verifyingContract']);
const FOLGA_DO_RELOGIO_SEGUNDOS = 60;
const FALHA_SEM_PERMISSAO = 'Sem permissão para assinar com a chave da carteira.';

export interface ClienteKmsAssinatura {
  send(comando: SignCommand): Promise<SignCommandOutput>;
}

export interface OpcoesDoSigner {
  kms: ClienteKmsAssinatura;
  keyId: string;
  endereco: `0x${string}`;
  payTo: `0x${string}`;
  valor: bigint;
  agora?: () => number;
  antesDeAssinar: (autorizacao: Autorizacao) => Promise<void>;
}

export type DadosTipados = Parameters<ClientEvmSigner['signTypedData']>[0];

export interface Autorizacao {
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: `0x${string}`;
}

export type ResultadoAutorizacao =
  { ok: true; autorizacao: Autorizacao } | { ok: false; recusa: Recusa };

export class FalhaDaCarteiraError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'FalhaDaCarteiraError';
  }
}

export class AssinaturaRecusadaError extends Error {
  readonly recusa: Recusa;

  constructor(recusa: Recusa) {
    super(recusa.mensagem);
    this.name = 'AssinaturaRecusadaError';
    this.recusa = recusa;
  }
}

function recusar(motivo: MotivoDeRecusa, mensagem: string): ResultadoAutorizacao {
  return { ok: false, recusa: { motivo, mensagem } };
}

function isTiposDaAutorizacao(tipos: Record<string, unknown>): boolean {
  const nomes = Object.keys(tipos);
  return (
    nomes.length === 1 &&
    nomes[0] === TIPO_PRIMARIO &&
    JSON.stringify(tipos[TIPO_PRIMARIO]) === JSON.stringify(CAMPOS_DA_AUTORIZACAO)
  );
}

function isDominioDoUsdc(dominio: Record<string, unknown>): boolean {
  const { name, version, chainId, verifyingContract } = dominio;
  return (
    Object.keys(dominio).every((chave) => CHAVES_DO_DOMINIO.has(chave)) &&
    name === NOME_EIP712 &&
    version === VERSAO_EIP712 &&
    (chainId === CHAIN_ID || chainId === BigInt(CHAIN_ID)) &&
    isMesmoEndereco(verifyingContract, ATIVO_USDC)
  );
}

export function readAutorizacao(
  dados: DadosTipados,
  endereco: `0x${string}`,
  payTo: `0x${string}`,
  valor: bigint,
  agoraSegundos: number,
): ResultadoAutorizacao {
  const { primaryType, types, domain, message } = dados;
  if (primaryType !== TIPO_PRIMARIO || !isTiposDaAutorizacao(types)) {
    return recusar('tipo', 'Só autorizações de transferência do USDC (EIP-3009) são assinadas.');
  }
  if (!isDominioDoUsdc(domain)) {
    return recusar('dominio', 'O domínio EIP-712 não é o do USDC da Base Sepolia.');
  }
  const { from, to, value, validAfter, validBefore, nonce } = message;
  if (!isMesmoEndereco(from, endereco)) {
    return recusar('origem', 'A autorização não sai da carteira do buyer.');
  }
  if (!isMesmoEndereco(to, payTo)) {
    return recusar('destinatario', 'A autorização não vai para o seller esperado.');
  }
  if (typeof value !== 'bigint' || value <= 0n || value !== valor) {
    return recusar('valor', 'O valor da autorização não é o preço da rota.');
  }
  if (
    typeof validAfter !== 'bigint' ||
    typeof validBefore !== 'bigint' ||
    validAfter < 0n ||
    validBefore > BigInt(agoraSegundos + PRAZO_MAXIMO_SEGUNDOS + FOLGA_DO_RELOGIO_SEGUNDOS)
  ) {
    return recusar('prazo', 'A autorização vale por tempo demais.');
  }
  if (typeof nonce !== 'string' || !isHex(nonce, { strict: true }) || nonce.length !== 66) {
    return recusar('tipo', 'O nonce da autorização não tem 32 bytes.');
  }
  return { ok: true, autorizacao: { value, validAfter, validBefore, nonce } };
}

export function hashAutorizacao(
  autorizacao: Autorizacao,
  endereco: `0x${string}`,
  payTo: `0x${string}`,
): `0x${string}` {
  return hashTypedData({
    domain: {
      name: NOME_EIP712,
      version: VERSAO_EIP712,
      chainId: CHAIN_ID,
      verifyingContract: ATIVO_USDC,
    },
    types: { TransferWithAuthorization: CAMPOS_DA_AUTORIZACAO },
    primaryType: TIPO_PRIMARIO,
    message: { from: endereco, to: payTo, ...autorizacao },
  });
}

export function getAssinaturaCompacta(der: Uint8Array): { r: bigint; s: bigint } {
  const assinatura = secp256k1.Signature.fromDER(der).normalizeS();
  return { r: assinatura.r, s: assinatura.s };
}

async function signDigest(
  kms: ClienteKmsAssinatura,
  keyId: string,
  hash: `0x${string}`,
): Promise<Uint8Array> {
  let resposta: SignCommandOutput | undefined;
  let falha: unknown;
  try {
    resposta = await kms.send(
      new SignCommand({
        KeyId: keyId,
        Message: hexToBytes(hash),
        MessageType: 'DIGEST',
        SigningAlgorithm: 'ECDSA_SHA_256',
      }),
    );
  } catch (erro) {
    falha = erro;
  }
  if (resposta === undefined) {
    const nome = falha instanceof Error ? falha.name : '';
    throw new FalhaDaCarteiraError(
      nome === 'AccessDeniedException' ? FALHA_SEM_PERMISSAO : getMensagemDeFalha(falha),
    );
  }
  const assinatura = resposta.Signature;
  if (assinatura === undefined) {
    throw new FalhaDaCarteiraError('O KMS não devolveu a assinatura.');
  }
  return assinatura;
}

export function createSignerKms(opcoes: OpcoesDoSigner): ClientEvmSigner {
  const { kms, keyId, valor, antesDeAssinar } = opcoes;
  const endereco = getAddress(opcoes.endereco);
  const payTo = getAddress(opcoes.payTo);
  const agora = opcoes.agora ?? (() => Math.floor(Date.now() / 1000));
  return {
    address: endereco,
    async signTypedData(dados) {
      const resultado = readAutorizacao(dados, endereco, payTo, valor, agora());
      if (!resultado.ok) {
        throw new AssinaturaRecusadaError(resultado.recusa);
      }
      await antesDeAssinar(resultado.autorizacao);
      const hash = hashAutorizacao(resultado.autorizacao, endereco, payTo);
      const { r, s } = getAssinaturaCompacta(await signDigest(kms, keyId, hash));
      for (const yParity of [0, 1]) {
        const assinatura = serializeSignature({
          r: numberToHex(r, { size: 32 }),
          s: numberToHex(s, { size: 32 }),
          yParity,
        });
        if ((await recoverAddress({ hash, signature: assinatura })) === endereco) {
          return assinatura;
        }
      }
      throw new FalhaDaCarteiraError(
        'A assinatura do KMS não corresponde ao endereço da carteira.',
      );
    },
  };
}
