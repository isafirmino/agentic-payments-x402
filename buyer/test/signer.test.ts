import { secp256k1 } from '@noble/curves/secp256k1';
import { x402Client } from '@x402/core/client';
import type { PaymentRequired } from '@x402/core/types';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { hexToBytes, recoverTypedDataAddress, verifyTypedData } from 'viem';
import type { TypedDataDefinition } from 'viem';
import { describe, expect, it } from 'vitest';
import type { DadosTipados } from '../src/signer.js';
import { AssinaturaRecusadaError, createSignerKms, getAssinaturaCompacta } from '../src/signer.js';
import { OfertaRecusadaError, createValidacaoAntesDeAssinar } from '../src/validate-oferta.js';
import { createKmsAssinaturaFalso } from './apoio.js';

const PAY_TO = '0x52908400098527886E0F7030069857D2E4169EE7';
const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const AGORA = 1_800_000_000;
const KEY_ARN = 'arn:aws:kms:us-east-1:123456789012:key/1234abcd-12ab-34cd-56ef-1234567890ab';

function buildDados(endereco: `0x${string}`, mudanca: Partial<DadosTipados> = {}): DadosTipados {
  return {
    domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: USDC },
    types: {
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    },
    primaryType: 'TransferWithAuthorization',
    message: {
      from: endereco,
      to: PAY_TO,
      value: 10_000n,
      validAfter: 0n,
      validBefore: BigInt(AGORA + 300),
      nonce: `0x${'ab'.repeat(32)}`,
    },
    ...mudanca,
  };
}

function setup() {
  const kms = createKmsAssinaturaFalso();
  const signer = createSignerKms({
    kms,
    keyId: KEY_ARN,
    endereco: kms.endereco,
    payTo: PAY_TO,
    valor: 10_000n,
    antesDeAssinar: () => Promise.resolve(),
    agora: () => AGORA,
  });
  return { kms, signer };
}

describe('createSignerKms', () => {
  it('assina pelo KMS e a assinatura recupera o endereço da carteira', async () => {
    const { kms, signer } = setup();
    const dados = buildDados(kms.endereco);
    const assinatura = await signer.signTypedData(dados);
    expect(
      await verifyTypedData({
        ...(dados as TypedDataDefinition),
        address: kms.endereco,
        signature: assinatura,
      }),
    ).toBe(true);
    expect(signer.address).toBe(kms.endereco);
  });

  it('pede ao KMS a assinatura do digest pelo ARN da chave', async () => {
    const { kms, signer } = setup();
    await signer.signTypedData(buildDados(kms.endereco));
    expect(kms.pedidos).toHaveLength(1);
    expect(kms.pedidos[0]?.input).toMatchObject({
      KeyId: KEY_ARN,
      MessageType: 'DIGEST',
      SigningAlgorithm: 'ECDSA_SHA_256',
    });
    expect(kms.pedidos[0]?.input.Message).toHaveLength(32);
  });

  it('normaliza o s alto que o KMS pode devolver', async () => {
    const { kms, signer } = setup();
    kms.forcarSAlto = true;
    const dados = buildDados(kms.endereco);
    const assinatura = await signer.signTypedData(dados);
    const s = BigInt(`0x${assinatura.slice(66, 130)}`);
    expect(s <= secp256k1.CURVE.n / 2n).toBe(true);
    expect(
      await recoverTypedDataAddress({ ...(dados as TypedDataDefinition), signature: assinatura }),
    ).toBe(kms.endereco);
  });

  it('falha se a assinatura do KMS não recupera o endereço da carteira', async () => {
    const { kms, signer } = setup();
    kms.chaveTrocada = true;
    await expect(signer.signTypedData(buildDados(kms.endereco))).rejects.toThrow(
      'A assinatura do KMS não corresponde ao endereço da carteira.',
    );
  });

  it('falha se o KMS não devolve a assinatura', async () => {
    const { kms, signer } = setup();
    kms.semAssinatura = true;
    await expect(signer.signTypedData(buildDados(kms.endereco))).rejects.toThrow(
      'O KMS não devolveu a assinatura.',
    );
  });

  const outro = '0x1111111111111111111111111111111111111111';
  it.each<[string, (endereco: `0x${string}`) => DadosTipados, string]>([
    ['outro tipo primário', (e) => ({ ...buildDados(e), primaryType: 'Permit' }), 'EIP-3009'],
    [
      'tipos alterados',
      (e) => {
        const dados = buildDados(e);
        return {
          ...dados,
          types: { TransferWithAuthorization: [{ name: 'to', type: 'address' }] },
        };
      },
      'EIP-3009',
    ],
    [
      'tipo extra',
      (e) => {
        const dados = buildDados(e);
        return { ...dados, types: { ...dados.types, Extra: [] } };
      },
      'EIP-3009',
    ],
    [
      'outro contrato',
      (e) => ({ ...buildDados(e), domain: { ...buildDados(e).domain, verifyingContract: outro } }),
      'domínio',
    ],
    [
      'outra rede',
      (e) => ({ ...buildDados(e), domain: { ...buildDados(e).domain, chainId: 8453 } }),
      'domínio',
    ],
    [
      'outro nome',
      (e) => ({ ...buildDados(e), domain: { ...buildDados(e).domain, name: 'USD Coin' } }),
      'domínio',
    ],
    [
      'outra versão',
      (e) => ({ ...buildDados(e), domain: { ...buildDados(e).domain, version: '1' } }),
      'domínio',
    ],
    [
      'outra origem',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, from: outro } }),
      'não sai da carteira',
    ],
    [
      'outro destinatário',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, to: outro } }),
      'seller esperado',
    ],
    [
      'valor acima do preço da rota',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, value: 10_001n } }),
      'preço da rota',
    ],
    [
      'valor abaixo do preço da rota',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, value: 9_999n } }),
      'preço da rota',
    ],
    [
      'valor de outra rota do catálogo',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, value: 30_000n } }),
      'preço da rota',
    ],
    [
      'valor zero',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, value: 0n } }),
      'preço da rota',
    ],
    [
      'valor em texto',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, value: '10000' } }),
      'preço da rota',
    ],
    [
      'domínio EIP-712 customizado sem rede e contrato',
      (e) => {
        const dados = buildDados(e);
        return {
          ...dados,
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
            ],
            ...dados.types,
          },
        };
      },
      'EIP-3009',
    ],
    [
      'salt no domínio',
      (e) => ({
        ...buildDados(e),
        domain: { ...buildDados(e).domain, salt: `0x${'11'.repeat(32)}` },
      }),
      'domínio',
    ],
    [
      'chainId em texto',
      (e) => ({
        ...buildDados(e),
        domain: { ...buildDados(e).domain, chainId: '84532' },
      }),
      'domínio',
    ],
    [
      'prazo em texto',
      (e) => ({
        ...buildDados(e),
        message: { ...buildDados(e).message, validBefore: String(AGORA + 300) },
      }),
      'tempo demais',
    ],
    [
      'validAfter negativo',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, validAfter: -1n } }),
      'tempo demais',
    ],
    [
      'nonce curto',
      (e) => ({ ...buildDados(e), message: { ...buildDados(e).message, nonce: '0xab' } }),
      '32 bytes',
    ],
    [
      'nonce que não é hex',
      (e) => ({
        ...buildDados(e),
        message: { ...buildDados(e).message, nonce: `0x${'zz'.repeat(32)}` },
      }),
      '32 bytes',
    ],
    [
      'prazo longo demais',
      (e) => ({
        ...buildDados(e),
        message: { ...buildDados(e).message, validBefore: BigInt(AGORA + 361) },
      }),
      'tempo demais',
    ],
  ])('recusa %s sem chamar o KMS', async (_caso, montar, mensagem) => {
    const { kms, signer } = setup();
    const erro = await signer.signTypedData(montar(kms.endereco)).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(AssinaturaRecusadaError);
    expect((erro as AssinaturaRecusadaError).recusa.mensagem).toContain(mensagem);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('assina o valor lido na conferência, mesmo se o campo mudar depois', async () => {
    const { kms, signer } = setup();
    const dados = buildDados(kms.endereco);
    let leituras = 0;
    const mensagem = {
      ...dados.message,
      get value() {
        leituras += 1;
        return leituras <= 1 ? 10_000n : 10n ** 12n;
      },
    };
    const assinatura = await signer.signTypedData({ ...dados, message: mensagem });
    expect(
      await verifyTypedData({
        ...(dados as TypedDataDefinition),
        address: kms.endereco,
        signature: assinatura,
      }),
    ).toBe(true);
  });

  it('chama antesDeAssinar com a autorização lida, antes do KMS', async () => {
    const kms = createKmsAssinaturaFalso();
    const ordem: string[] = [];
    const signer = createSignerKms({
      kms,
      keyId: KEY_ARN,
      endereco: kms.endereco,
      payTo: PAY_TO,
      valor: 10_000n,
      agora: () => AGORA,
      antesDeAssinar: (autorizacao) => {
        ordem.push(`registro ${autorizacao.nonce} ${String(autorizacao.validBefore)}`);
        expect(kms.pedidos).toHaveLength(0);
        return Promise.resolve();
      },
    });
    await signer.signTypedData(buildDados(kms.endereco));
    expect(ordem).toEqual([`registro 0x${'ab'.repeat(32)} ${String(AGORA + 300)}`]);
    expect(kms.pedidos).toHaveLength(1);
  });

  it('não chama o KMS quando antesDeAssinar falha', async () => {
    const kms = createKmsAssinaturaFalso();
    const signer = createSignerKms({
      kms,
      keyId: KEY_ARN,
      endereco: kms.endereco,
      payTo: PAY_TO,
      valor: 10_000n,
      agora: () => AGORA,
      antesDeAssinar: () => Promise.reject(new Error('sem reserva')),
    });
    await expect(signer.signTypedData(buildDados(kms.endereco))).rejects.toThrow('sem reserva');
    expect(kms.pedidos).toHaveLength(0);
  });

  it('não chama antesDeAssinar quando a autorização é recusada', async () => {
    const kms = createKmsAssinaturaFalso();
    let chamadas = 0;
    const signer = createSignerKms({
      kms,
      keyId: KEY_ARN,
      endereco: kms.endereco,
      payTo: PAY_TO,
      valor: 10_000n,
      agora: () => AGORA,
      antesDeAssinar: () => {
        chamadas += 1;
        return Promise.resolve();
      },
    });
    const dados = buildDados(kms.endereco);
    await expect(
      signer.signTypedData({ ...dados, message: { ...dados.message, value: 30_000n } }),
    ).rejects.toThrow();
    expect(chamadas).toBe(0);
  });

  it('aceita endereço e payTo em minúsculas na criação do signer', async () => {
    const kms = createKmsAssinaturaFalso();
    const signer = createSignerKms({
      kms,
      keyId: KEY_ARN,
      endereco: kms.endereco.toLowerCase() as `0x${string}`,
      payTo: PAY_TO.toLowerCase() as `0x${string}`,
      valor: 10_000n,
      antesDeAssinar: () => Promise.resolve(),
      agora: () => AGORA,
    });
    expect(signer.address).toBe(kms.endereco);
    await expect(signer.signTypedData(buildDados(kms.endereco))).resolves.toMatch(/^0x/);
  });

  it.each([
    ['AccessDeniedException', 'Sem permissão para assinar com a chave da carteira.'],
    [
      'KMSInvalidStateException',
      'A chave da carteira não está utilizável (desabilitada ou com exclusão agendada).',
    ],
    ['ThrottlingException', 'Falha ao consultar o KMS (ThrottlingException).'],
  ])('traduz a falha %s do KMS sem repassar a mensagem do SDK', async (nome, mensagem) => {
    const { kms, signer } = setup();
    const falha = new Error('User: arn:aws:sts::123456789012:assumed-role/x/y is not authorized');
    falha.name = nome;
    kms.falha = falha;
    await expect(signer.signTypedData(buildDados(kms.endereco))).rejects.toThrow(mensagem);
  });

  it('recupera o v nas duas paridades, com chaves fixas', async () => {
    const paridades = new Set<number>();
    for (let indice = 1; indice <= 8; indice += 1) {
      const chave = new Uint8Array(32);
      chave[31] = indice;
      const kms = createKmsAssinaturaFalso(chave);
      const signer = createSignerKms({
        kms,
        keyId: KEY_ARN,
        endereco: kms.endereco,
        payTo: PAY_TO,
        valor: 10_000n,
        antesDeAssinar: () => Promise.resolve(),
        agora: () => AGORA,
      });
      const assinatura = await signer.signTypedData(buildDados(kms.endereco));
      paridades.add(Number.parseInt(assinatura.slice(130), 16) - 27);
    }
    expect([...paridades].sort()).toEqual([0, 1]);
  });

  it('aceita chainId em bigint e o prazo no limite com folga', async () => {
    const { kms, signer } = setup();
    const dados = buildDados(kms.endereco);
    const comBigint = {
      ...dados,
      domain: { ...dados.domain, chainId: 84532n },
      message: { ...dados.message, validBefore: BigInt(AGORA + 360) },
    };
    await expect(signer.signTypedData(comBigint)).resolves.toMatch(/^0x[0-9a-f]{130}$/);
  });
});

describe('getAssinaturaCompacta', () => {
  it('recusa DER malformado', () => {
    expect(() => getAssinaturaCompacta(hexToBytes('0x3000'))).toThrow();
  });
});

describe('fluxo com o cliente x402', () => {
  function buildPaymentRequired(amount: string): PaymentRequired {
    return {
      x402Version: 2,
      resource: {
        url: 'http://localhost:3000/agenda/cotacoes',
        description: 'agenda',
        mimeType: 'application/json',
      },
      accepts: [
        {
          scheme: 'exact',
          network: 'eip155:84532',
          asset: USDC,
          amount,
          payTo: PAY_TO,
          maxTimeoutSeconds: 300,
          extra: { name: 'USDC', version: '2' },
        },
      ],
    };
  }

  function buildCliente() {
    const kms = createKmsAssinaturaFalso();
    const signer = createSignerKms({
      kms,
      keyId: KEY_ARN,
      endereco: kms.endereco,
      payTo: PAY_TO,
      valor: 10_000n,
      antesDeAssinar: () => Promise.resolve(),
    });
    const cliente = new x402Client()
      .register('eip155:84532', new ExactEvmScheme(signer))
      .onBeforePaymentCreation(createValidacaoAntesDeAssinar({ payTo: PAY_TO, valor: 10_000n }));
    return { kms, cliente };
  }

  it('cria o pagamento da agenda assinado pela carteira', async () => {
    const { kms, cliente } = buildCliente();
    const pagamento = await cliente.createPaymentPayload(buildPaymentRequired('10000'));
    const { authorization, signature } = pagamento.payload as {
      authorization: {
        from: string;
        to: string;
        value: string;
        validAfter: string;
        validBefore: string;
        nonce: `0x${string}`;
      };
      signature: `0x${string}`;
    };
    expect(authorization).toMatchObject({ from: kms.endereco, to: PAY_TO, value: '10000' });
    expect(
      await verifyTypedData({
        address: kms.endereco,
        domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: USDC },
        types: buildDados(kms.endereco).types,
        primaryType: 'TransferWithAuthorization',
        message: {
          from: kms.endereco,
          to: PAY_TO,
          value: 10_000n,
          validAfter: BigInt(authorization.validAfter),
          validBefore: BigInt(authorization.validBefore),
          nonce: authorization.nonce,
        },
        signature,
      }),
    ).toBe(true);
  });

  it('não chega ao KMS quando a oferta cobra outro preço', async () => {
    const { kms, cliente } = buildCliente();
    const erro: unknown = await cliente
      .createPaymentPayload(buildPaymentRequired('50000'))
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(OfertaRecusadaError);
    expect((erro as OfertaRecusadaError).recusa.motivo).toBe('valor');
    expect(kms.pedidos).toHaveLength(0);
  });
});
