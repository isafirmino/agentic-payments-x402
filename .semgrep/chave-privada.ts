import { privateKeyToAccount } from 'viem/accounts';

// ruleid: chave-privada-em-env-ts
const chave = process.env.EVM_PRIVATE_KEY;

// ruleid: chave-privada-em-env-ts
const frase = process.env['WALLET_MNEMONIC'];

// ok: chave-privada-em-env-ts
const keyId = process.env.KMS_KEY_ID;

// ruleid: conta-local-viem
const conta = privateKeyToAccount('0x0000000000000000000000000000000000000000000000000000000000000001');

export { chave, frase, keyId, conta };
