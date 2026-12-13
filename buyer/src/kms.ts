import { createPublicKey } from 'node:crypto';
import { GetPublicKeyCommand } from '@aws-sdk/client-kms';
import type { GetPublicKeyCommandOutput } from '@aws-sdk/client-kms';
import { bytesToHex } from 'viem';
import { publicKeyToAddress } from 'viem/accounts';
import { ALIAS_DA_CHAVE } from './config.js';

const PREFIXO_SPKI_SECP256K1 = Uint8Array.from([
  0x30, 0x56, 0x30, 0x10, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x05, 0x2b,
  0x81, 0x04, 0x00, 0x0a, 0x03, 0x42, 0x00,
]);
const TAMANHO_DO_PONTO = 65;
const PONTO_NAO_COMPRIMIDO = 0x04;

const MENSAGENS_DE_FALHA: Record<string, string> = {
  NotFoundException:
    'A chave da carteira não foi encontrada: confira se o deploy do infra foi feito.',
  DisabledException: 'A chave da carteira está desabilitada.',
  KMSInvalidStateException:
    'A chave da carteira não está utilizável (desabilitada ou com exclusão agendada).',
  AccessDeniedException: 'Sem permissão para ler a chave pública da carteira.',
  ExpiredTokenException: 'A sessão AWS expirou: entre de novo com o SSO.',
  CredentialsProviderError: 'Sem credenciais AWS: entre com o SSO e ative o perfil.',
};

export interface ClienteKms {
  send(comando: GetPublicKeyCommand): Promise<GetPublicKeyCommandOutput>;
}

export interface Carteira {
  endereco: `0x${string}`;
  keyId: string;
}

export type ResultadoCarteira = { ok: true; carteira: Carteira } | { ok: false; erro: string };

function hasPrefixo(der: Uint8Array): boolean {
  return PREFIXO_SPKI_SECP256K1.every((byte, indice) => der[indice] === byte);
}

function isPontoDaCurva(der: Uint8Array): boolean {
  try {
    const chave = createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' });
    return chave.asymmetricKeyDetails?.namedCurve === 'secp256k1';
  } catch {
    return false;
  }
}

export function getPontoDaChavePublica(der: Uint8Array): Uint8Array | undefined {
  if (
    der.length !== PREFIXO_SPKI_SECP256K1.length + TAMANHO_DO_PONTO ||
    !hasPrefixo(der) ||
    der[PREFIXO_SPKI_SECP256K1.length] !== PONTO_NAO_COMPRIMIDO ||
    !isPontoDaCurva(der)
  ) {
    return undefined;
  }
  return der.slice(PREFIXO_SPKI_SECP256K1.length);
}

export function getIdentificadorDaChave(keyId: string): string {
  return keyId.split('/').at(-1) ?? keyId;
}

export function getMensagemDeFalha(erro: unknown): string {
  const nome = erro instanceof Error ? erro.name : 'desconhecida';
  return MENSAGENS_DE_FALHA[nome] ?? `Falha ao consultar o KMS (${nome}).`;
}

export async function getEnderecoCarteira(
  kms: ClienteKms,
  keyId: string = ALIAS_DA_CHAVE,
): Promise<ResultadoCarteira> {
  let resposta: GetPublicKeyCommandOutput;
  try {
    resposta = await kms.send(new GetPublicKeyCommand({ KeyId: keyId }));
  } catch (erro) {
    return { ok: false, erro: getMensagemDeFalha(erro) };
  }
  if (resposta.KeySpec !== 'ECC_SECG_P256K1' || resposta.KeyUsage !== 'SIGN_VERIFY') {
    return {
      ok: false,
      erro: `A chave ${keyId} precisa ser ECC_SECG_P256K1 de assinatura (SIGN_VERIFY); veio ${String(resposta.KeySpec)} / ${String(resposta.KeyUsage)}.`,
    };
  }
  if (resposta.KeyId === undefined || resposta.PublicKey === undefined) {
    return { ok: false, erro: `O KMS não devolveu o KeyId e a chave pública de ${keyId}.` };
  }
  const ponto = getPontoDaChavePublica(resposta.PublicKey);
  if (ponto === undefined) {
    return {
      ok: false,
      erro: `A chave pública de ${keyId} não é um ponto secp256k1 válido no formato SPKI.`,
    };
  }
  return {
    ok: true,
    carteira: { endereco: publicKeyToAddress(bytesToHex(ponto)), keyId: resposta.KeyId },
  };
}
