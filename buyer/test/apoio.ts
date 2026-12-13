import { generateKeyPairSync } from 'node:crypto';
import type {
  GetPublicKeyCommand,
  GetPublicKeyCommandOutput,
  SignCommand,
} from '@aws-sdk/client-kms';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, getAddress, keccak256 } from 'viem';
import { publicKeyToAddress } from 'viem/accounts';
import type { ClienteKms } from '../src/kms.js';
import type { ClienteKmsAssinatura } from '../src/signer.js';

export const KEY_ID = '1234abcd-12ab-34cd-56ef-1234567890ab';
export const KEY_ARN = `arn:aws:kms:us-east-1:123456789012:key/${KEY_ID}`;

export function createChavePublicaSpki(): Uint8Array {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return new Uint8Array(publicKey.export({ type: 'spki', format: 'der' }));
}

export function deriveEndereco(spki: Uint8Array): `0x${string}` {
  const coordenadas = spki.slice(spki.length - 64);
  return getAddress(`0x${keccak256(coordenadas).slice(-40)}`);
}

export interface KmsFalso extends ClienteKms {
  readonly endereco: `0x${string}`;
  readonly pedidos: GetPublicKeyCommand[];
  resposta: Partial<GetPublicKeyCommandOutput>;
  falha: Error | undefined;
}

export function createKmsFalso(spki: Uint8Array = createChavePublicaSpki()): KmsFalso {
  const pedidos: GetPublicKeyCommand[] = [];
  const kms: KmsFalso = {
    endereco: deriveEndereco(spki),
    pedidos,
    resposta: {
      KeyId: KEY_ARN,
      KeySpec: 'ECC_SECG_P256K1',
      KeyUsage: 'SIGN_VERIFY',
      PublicKey: spki,
    },
    falha: undefined,
    send(comando) {
      pedidos.push(comando);
      return kms.falha === undefined
        ? Promise.resolve({ $metadata: {}, ...kms.resposta })
        : Promise.reject(kms.falha);
    },
  };
  return kms;
}

export interface KmsAssinaturaFalso extends ClienteKmsAssinatura {
  readonly endereco: `0x${string}`;
  readonly pedidos: SignCommand[];
  forcarSAlto: boolean;
  semAssinatura: boolean;
  chaveTrocada: boolean;
  falha: Error | undefined;
}

export function createKmsAssinaturaFalso(
  chave: Uint8Array = secp256k1.utils.randomPrivateKey(),
): KmsAssinaturaFalso {
  const outraChave = secp256k1.utils.randomPrivateKey();
  const pedidos: SignCommand[] = [];
  const kms: KmsAssinaturaFalso = {
    endereco: publicKeyToAddress(bytesToHex(secp256k1.getPublicKey(chave, false))),
    pedidos,
    forcarSAlto: false,
    semAssinatura: false,
    chaveTrocada: false,
    falha: undefined,
    send(comando) {
      pedidos.push(comando);
      if (kms.falha !== undefined) {
        return Promise.reject(kms.falha);
      }
      if (kms.semAssinatura) {
        return Promise.resolve({ $metadata: {} });
      }
      const digest = comando.input.Message ?? new Uint8Array();
      const assinatura = secp256k1.sign(digest, kms.chaveTrocada ? outraChave : chave, {
        lowS: true,
        prehash: false,
      });
      const final = kms.forcarSAlto
        ? new secp256k1.Signature(assinatura.r, secp256k1.CURVE.n - assinatura.s)
        : assinatura;
      return Promise.resolve({ $metadata: {}, Signature: final.toDERRawBytes() });
    },
  };
  return kms;
}
