import { generateKeyPairSync } from 'node:crypto';
import type { GetPublicKeyCommand, GetPublicKeyCommandOutput } from '@aws-sdk/client-kms';
import { getAddress, keccak256 } from 'viem';
import type { ClienteKms } from '../src/kms.js';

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
