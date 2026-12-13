import { KMSClient } from '@aws-sdk/client-kms';
import { REGIAO } from '../config.js';
import { getEnderecoCarteira, getIdentificadorDaChave } from '../kms.js';

const resultado = await getEnderecoCarteira(new KMSClient({ region: REGIAO }));
if (!resultado.ok) {
  console.error(resultado.erro);
  process.exit(1);
}
console.log(`Endereço da carteira: ${resultado.carteira.endereco}`);
console.log(`Chave KMS: ${getIdentificadorDaChave(resultado.carteira.keyId)}`);
