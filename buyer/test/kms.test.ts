import { hexToBytes } from 'viem';
import { describe, expect, it } from 'vitest';
import { ALIAS_DA_CHAVE } from '../src/config.js';
import {
  getEnderecoCarteira,
  getIdentificadorDaChave,
  getMensagemDeFalha,
  getPontoDaChavePublica,
} from '../src/kms.js';
import { KEY_ARN, KEY_ID, createChavePublicaSpki, createKmsFalso } from './apoio.js';

const PREFIXO_SPKI = hexToBytes('0x3056301006072a8648ce3d020106052b8104000a034200');
const PONTO_DO_GERADOR = hexToBytes(
  '0x0479be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8',
);
const ENDERECO_DO_GERADOR = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const SPKI_DO_GERADOR = Uint8Array.from([...PREFIXO_SPKI, ...PONTO_DO_GERADOR]);

function withFalha(nome: string): Error {
  const erro = new Error('mensagem do SDK com arn:aws:sts::123456789012:assumed-role/x/y');
  erro.name = nome;
  return erro;
}

describe('getEnderecoCarteira', () => {
  it('deriva o endereço conhecido da chave pública do gerador da curva, com checksum', async () => {
    const resultado = await getEnderecoCarteira(createKmsFalso(SPKI_DO_GERADOR));
    expect(resultado).toEqual({
      ok: true,
      carteira: { endereco: ENDERECO_DO_GERADOR, keyId: KEY_ARN },
    });
  });

  it('deriva o endereço de uma chave secp256k1 gerada pelo Node no formato SPKI', async () => {
    const kms = createKmsFalso();
    const resultado = await getEnderecoCarteira(kms);
    expect(resultado.ok && resultado.carteira.endereco).toBe(kms.endereco);
  });

  it('usa o prefixo SPKI que o Node gera para secp256k1', () => {
    expect(createChavePublicaSpki().slice(0, PREFIXO_SPKI.length)).toEqual(PREFIXO_SPKI);
  });

  it('pede a chave pública pelo alias da carteira', async () => {
    const kms = createKmsFalso();
    await getEnderecoCarteira(kms);
    expect(kms.pedidos.map((pedido) => pedido.input)).toEqual([{ KeyId: ALIAS_DA_CHAVE }]);
  });

  it.each([
    ['tipo errado', { KeySpec: 'ECC_NIST_P256' as const }],
    ['uso errado', { KeyUsage: 'ENCRYPT_DECRYPT' as const }],
    ['tipo ausente', { KeySpec: undefined }],
  ])('recusa chave com %s', async (_caso, mudanca) => {
    const kms = createKmsFalso();
    Object.assign(kms.resposta, mudanca);
    const resultado = await getEnderecoCarteira(kms);
    expect(!resultado.ok && resultado.erro).toMatch(/precisa ser ECC_SECG_P256K1 de assinatura/);
  });

  it.each([
    ['sem chave pública', { PublicKey: undefined }],
    ['sem KeyId', { KeyId: undefined }],
  ])('recusa resposta %s', async (_caso, mudanca) => {
    const kms = createKmsFalso();
    Object.assign(kms.resposta, mudanca);
    const resultado = await getEnderecoCarteira(kms);
    expect(!resultado.ok && resultado.erro).toMatch(/não devolveu o KeyId e a chave pública/);
  });

  it('recusa chave pública inválida em vez de derivar um endereço', async () => {
    const kms = createKmsFalso(new Uint8Array(88));
    const resultado = await getEnderecoCarteira(kms);
    expect(!resultado.ok && resultado.erro).toMatch(/não é um ponto secp256k1 válido/);
  });

  it.each([
    ['NotFoundException', /não foi encontrada: confira se o deploy/],
    ['DisabledException', /está desabilitada/],
    ['KMSInvalidStateException', /não está utilizável/],
    ['AccessDeniedException', /Sem permissão para ler a chave pública/],
    ['ExpiredTokenException', /sessão AWS expirou/],
    ['CredentialsProviderError', /Sem credenciais AWS/],
    ['ThrottlingException', /^Falha ao consultar o KMS \(ThrottlingException\)\.$/],
  ])('traduz a falha %s sem repassar a mensagem do SDK', async (nome, mensagem) => {
    const kms = createKmsFalso();
    kms.falha = withFalha(nome);
    const resultado = await getEnderecoCarteira(kms);
    expect(!resultado.ok && resultado.erro).toMatch(mensagem);
    expect(!resultado.ok && resultado.erro).not.toMatch(/arn:|123456789012/);
  });
});

describe('getPontoDaChavePublica', () => {
  it('extrai o ponto não comprimido depois do prefixo', () => {
    expect(getPontoDaChavePublica(SPKI_DO_GERADOR)).toEqual(PONTO_DO_GERADOR);
  });

  const foraDaCurva = Uint8Array.from(SPKI_DO_GERADOR);
  foraDaCurva[87] = (foraDaCurva[87] ?? 0) ^ 1;

  it.each([
    ['curta', SPKI_DO_GERADOR.slice(0, 87)],
    ['longa', Uint8Array.from([...SPKI_DO_GERADOR, 0])],
    [
      'com prefixo de outra curva',
      Uint8Array.from([...SPKI_DO_GERADOR.slice(0, 19), 0x0b, ...SPKI_DO_GERADOR.slice(20)]),
    ],
    [
      'com ponto comprimido',
      Uint8Array.from([...PREFIXO_SPKI, 0x02, ...PONTO_DO_GERADOR.slice(1)]),
    ],
    ['com ponto fora da curva', foraDaCurva],
    ['vazia', new Uint8Array()],
  ])('recusa chave %s', (_caso, der) => {
    expect(getPontoDaChavePublica(der)).toBeUndefined();
  });
});

describe('getIdentificadorDaChave', () => {
  it('tira a conta do ARN e mostra só o identificador da chave', () => {
    expect(getIdentificadorDaChave(KEY_ARN)).toBe(KEY_ID);
  });

  it('mantém um identificador que já vem sem ARN', () => {
    expect(getIdentificadorDaChave(KEY_ID)).toBe(KEY_ID);
  });
});

describe('getMensagemDeFalha', () => {
  it('trata uma falha que não é Error', () => {
    expect(getMensagemDeFalha('texto')).toBe('Falha ao consultar o KMS (desconhecida).');
  });
});
