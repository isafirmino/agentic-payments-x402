import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import type { PaymentRequired } from '@x402/core/types';
import { verifyTypedData } from 'viem';
import { describe, expect, it } from 'vitest';
import { createClientePagador, createFetchSemRedirecionar } from '../src/cliente.js';
import {
  createFetchRegistrado,
  createRegistro,
  formatEvidencia,
  isCompraLiquidada,
} from '../src/evidencia.js';
import { OfertaRecusadaError } from '../src/validate-oferta.js';
import { KEY_ARN, createKmsAssinaturaFalso } from './apoio.js';

const PAY_TO = '0x52908400098527886E0F7030069857D2E4169EE7';
const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const URL_DA_AGENDA = 'http://localhost:3000/agenda/cotacoes';
const HASH = `0x${'ab'.repeat(32)}`;
const DADO = { cotacoes: [{ evento: 'Show', precoCentavos: 12000 }] };

function buildPaymentRequired(mudanca: Record<string, unknown> = {}): PaymentRequired {
  return {
    x402Version: 2,
    resource: { url: URL_DA_AGENDA, description: 'agenda', mimeType: 'application/json' },
    accepts: [
      {
        scheme: 'exact',
        network: 'eip155:84532',
        asset: USDC,
        amount: '10000',
        payTo: PAY_TO,
        maxTimeoutSeconds: 300,
        extra: { name: 'USDC', version: '2' },
        ...mudanca,
      },
    ],
  };
}

interface SellerFalso {
  fetch: typeof globalThis.fetch;
  pedidos: Request[];
}

function createSellerFalso(oferta: PaymentRequired = buildPaymentRequired()): SellerFalso {
  const pedidos: Request[] = [];
  const fetch: typeof globalThis.fetch = (entrada, init) => {
    const pedido = new Request(entrada, init);
    pedidos.push(pedido);
    const pagamento = pedido.headers.get('PAYMENT-SIGNATURE');
    if (pagamento === null) {
      return Promise.resolve(
        new Response('{}', {
          status: 402,
          headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(oferta) },
        }),
      );
    }
    const { payload } = decodePaymentSignatureHeader(pagamento);
    const { authorization } = payload as { authorization: { from: string } };
    return Promise.resolve(
      new Response(JSON.stringify(DADO), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'PAYMENT-RESPONSE': encodePaymentResponseHeader({
            success: true,
            transaction: HASH,
            network: 'eip155:84532',
            payer: authorization.from,
          }),
        },
      }),
    );
  };
  return { fetch, pedidos };
}

function setup(seller: SellerFalso = createSellerFalso()) {
  const kms = createKmsAssinaturaFalso();
  const registro = createRegistro();
  const fetchPagador = createClientePagador({
    kms,
    carteira: { endereco: kms.endereco, keyId: KEY_ARN },
    payTo: PAY_TO,
    sellerUrl: 'http://localhost:3000',
    fetch: createFetchRegistrado(seller.fetch, registro),
  });
  return { kms, registro, fetchPagador, seller };
}

describe('createClientePagador', () => {
  it('paga a agenda: recebe o 402, assina pelo KMS e entrega o dado', async () => {
    const { kms, registro, fetchPagador, seller } = setup();
    const resposta = await fetchPagador(URL_DA_AGENDA);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual(DADO);
    expect(seller.pedidos).toHaveLength(2);
    expect(kms.pedidos).toHaveLength(1);

    const { payload } = decodePaymentSignatureHeader(
      seller.pedidos[1]?.headers.get('PAYMENT-SIGNATURE') ?? '',
    );
    const { authorization, signature } = payload as {
      authorization: Record<string, string>;
      signature: `0x${string}`;
    };
    expect(authorization).toMatchObject({ from: kms.endereco, to: PAY_TO, value: '10000' });
    expect(
      await verifyTypedData({
        address: kms.endereco,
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
          from: kms.endereco,
          to: PAY_TO,
          value: 10_000n,
          validAfter: BigInt(authorization.validAfter ?? ''),
          validBefore: BigInt(authorization.validBefore ?? ''),
          nonce: authorization.nonce as `0x${string}`,
        },
        signature,
      }),
    ).toBe(true);

    expect(registro.pagamentoRequerido?.accepts[0]?.amount).toBe('10000');
    expect(seller.pedidos.every((pedido) => pedido.redirect === 'error')).toBe(true);
    expect(registro.pagamento?.payload).toHaveProperty('signature', signature);
    expect(registro.liquidacao).toMatchObject({ success: true, transaction: HASH });
  });

  it.each([
    ['destinatário', { payTo: '0x1111111111111111111111111111111111111111' }, 'destinatario'],
    ['valor', { amount: '50000' }, 'valor'],
    ['prazo', { maxTimeoutSeconds: 900 }, 'prazo'],
  ])(
    'não chega ao KMS quando o %s da oferta é outro e devolve a recusa tipada',
    async (_campo, mudanca, motivo) => {
      const { kms, fetchPagador, seller } = setup(createSellerFalso(buildPaymentRequired(mudanca)));
      const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(OfertaRecusadaError);
      expect((erro as OfertaRecusadaError).recusa.motivo).toBe(motivo);
      expect(kms.pedidos).toHaveLength(0);
      expect(seller.pedidos).toHaveLength(1);
    },
  );

  it('também não chega ao KMS com outro ativo, barrado antes pelo controle de gasto do SDK', async () => {
    const { kms, fetchPagador } = setup(
      createSellerFalso(
        buildPaymentRequired({ asset: '0x2222222222222222222222222222222222222222' }),
      ),
    );
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toThrow(/spendControls/);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('devolve a falha do KMS traduzida, não o erro genérico do SDK', async () => {
    const { kms, fetchPagador } = setup();
    const falha = new Error('User: arn:aws:sts::123456789012:assumed-role/x/y is not authorized');
    falha.name = 'AccessDeniedException';
    kms.falha = falha;
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toThrow(
      'Sem permissão para assinar com a chave da carteira.',
    );
  });

  it('mantém o erro de cada compra separado em compras simultâneas no mesmo cliente', async () => {
    const valida = createSellerFalso();
    const invalida = createSellerFalso(buildPaymentRequired({ amount: '50000' }));
    const pedidos: Request[] = [];
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      fetch: async (entrada, init) => {
        const pedido = new Request(entrada, init);
        pedidos.push(pedido);
        if (pedido.url.endsWith('?caso=quebrado')) {
          return new Response('{}', { status: 402 });
        }
        if (pedido.url.endsWith('?caso=ok')) {
          await new Promise((pronto) => setTimeout(pronto, 20));
          return valida.fetch(pedido);
        }
        return invalida.fetch(pedido);
      },
    });
    const [ok, recusada] = await Promise.allSettled([
      fetchPagador(`${URL_DA_AGENDA}?caso=ok`),
      fetchPagador(`${URL_DA_AGENDA}?caso=ruim`),
    ]);
    expect(ok.status).toBe('fulfilled');
    expect(recusada.status === 'rejected' && recusada.reason).toBeInstanceOf(OfertaRecusadaError);
    expect(pedidos.map((pedido) => pedido.redirect)).toEqual(['error', 'error', 'error']);
    await expect(fetchPagador(`${URL_DA_AGENDA}?caso=ruim`)).rejects.toBeInstanceOf(
      OfertaRecusadaError,
    );
    const seguinte: unknown = await fetchPagador(`${URL_DA_AGENDA}?caso=quebrado`).catch(
      (e: unknown) => e,
    );
    expect(seguinte).not.toBeInstanceOf(OfertaRecusadaError);
    expect((seguinte as Error).message).toMatch(/Failed to parse payment requirements/);
  });

  it('recusa uma rota sem preço antes de qualquer requisição ao seller', async () => {
    const { kms, fetchPagador, seller } = setup();
    const erro: unknown = await fetchPagador('http://localhost:3000/catalogo').catch(
      (e: unknown) => e,
    );
    expect(erro).toBeInstanceOf(OfertaRecusadaError);
    expect((erro as OfertaRecusadaError).recusa).toEqual({
      motivo: 'rota',
      mensagem:
        'Rota recusada; o buyer só compra agenda, bilheteria e mobilidade, no seller configurado.',
    });
    expect(seller.pedidos).toHaveLength(0);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('recusa a rota certa em outro host antes de qualquer requisição', async () => {
    const { kms, fetchPagador, seller } = setup();
    const erro: unknown = await fetchPagador('https://atacante.exemplo/bilheteria/cotacoes').catch(
      (e: unknown) => e,
    );
    expect((erro as OfertaRecusadaError).recusa.motivo).toBe('rota');
    expect(seller.pedidos).toHaveLength(0);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('paga cada rota pelo próprio preço em compras simultâneas no mesmo cliente', async () => {
    const agenda = createSellerFalso(buildPaymentRequired({ amount: '10000' }));
    const bilheteria = createSellerFalso(buildPaymentRequired({ amount: '30000' }));
    const kms = createKmsAssinaturaFalso();
    const valores: string[] = [];
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      fetch: async (entrada, init) => {
        const pedido = new Request(entrada, init);
        const pagamento = pedido.headers.get('PAYMENT-SIGNATURE');
        if (pagamento !== null) {
          const { payload } = decodePaymentSignatureHeader(pagamento);
          valores.push((payload as { authorization: { value: string } }).authorization.value);
        }
        if (pedido.url.includes('/agenda/')) {
          await new Promise((pronto) => setTimeout(pronto, 20));
          return agenda.fetch(pedido);
        }
        return bilheteria.fetch(pedido);
      },
    });
    const resultados = await Promise.allSettled([
      fetchPagador('http://localhost:3000/agenda/cotacoes'),
      fetchPagador('http://localhost:3000/bilheteria/cotacoes'),
    ]);
    expect(resultados.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(valores.sort()).toEqual(['10000', '30000']);

    const trocada = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      fetch: (entrada, init) => {
        const pedido = new Request(entrada, init);
        return pedido.url.includes('/agenda/') ? bilheteria.fetch(pedido) : agenda.fetch(pedido);
      },
    });
    const cruzadas = await Promise.allSettled([
      trocada('http://localhost:3000/agenda/cotacoes'),
      trocada('http://localhost:3000/bilheteria/cotacoes'),
    ]);
    expect(
      cruzadas.map(
        (r) => r.status === 'rejected' && (r.reason as OfertaRecusadaError).recusa.motivo,
      ),
    ).toEqual(['valor', 'valor']);
  });

  it('paga a bilheteria pelo preço dela', async () => {
    const { kms, fetchPagador } = setup(
      createSellerFalso(buildPaymentRequired({ amount: '30000' })),
    );
    const resposta = await fetchPagador('http://localhost:3000/bilheteria/cotacoes?tipo=barco');
    expect(resposta.status).toBe(200);
    expect(kms.pedidos).toHaveLength(1);
  });

  it.each([
    ['a bilheteria cobrando o preço da mobilidade', '/bilheteria/cotacoes', '20000'],
    ['a agenda cobrando o preço da bilheteria', '/agenda/cotacoes', '30000'],
  ])('recusa %s sem chamar o KMS', async (_caso, rota, amount) => {
    const { kms, fetchPagador, seller } = setup(
      createSellerFalso(buildPaymentRequired({ amount })),
    );
    const erro: unknown = await fetchPagador(`http://localhost:3000${rota}`).catch(
      (e: unknown) => e,
    );
    expect(erro).toBeInstanceOf(OfertaRecusadaError);
    expect((erro as OfertaRecusadaError).recusa.motivo).toBe('valor');
    expect(seller.pedidos).toHaveLength(1);
    expect(kms.pedidos).toHaveLength(0);
  });

  it('repassa o erro do SDK quando não houve recusa nem falha de assinatura', async () => {
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      fetch: () => Promise.resolve(new Response('{}', { status: 402 })),
    });
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toThrow(
      /Failed to parse payment requirements/,
    );
  });

  it('devolve sem pagar o que não é 402', async () => {
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      fetch: () => Promise.resolve(new Response('livre', { status: 200 })),
    });
    const resposta = await fetchPagador(URL_DA_AGENDA);
    expect(await resposta.text()).toBe('livre');
    expect(kms.pedidos).toHaveLength(0);
  });
});

describe('createFetchSemRedirecionar', () => {
  it('pede ao fetch para falhar em redirecionamento, mesmo se o chamador pedir para seguir', async () => {
    const pedidos: Request[] = [];
    const semRedirecionar = createFetchSemRedirecionar((entrada) => {
      pedidos.push(entrada as Request);
      return Promise.resolve(new Response('ok'));
    });
    await semRedirecionar(URL_DA_AGENDA, { redirect: 'follow' });
    expect(pedidos[0]?.redirect).toBe('error');
  });

  it('falha de fato quando o servidor redireciona, sem chegar ao destino', async () => {
    const { createServer } = await import('node:http');
    let acessosAoDestino = 0;
    const servidor = createServer((pedido, resposta) => {
      if (pedido.url === '/destino') {
        acessosAoDestino += 1;
        resposta.writeHead(200).end('ok');
        return;
      }
      resposta.writeHead(302, { location: '/destino' }).end();
    });
    await new Promise<void>((pronto) => servidor.listen(0, '127.0.0.1', pronto));
    const endereco = servidor.address();
    const porta = typeof endereco === 'object' && endereco !== null ? endereco.port : 0;
    try {
      await expect(
        createFetchSemRedirecionar(globalThis.fetch)(`http://127.0.0.1:${String(porta)}/`),
      ).rejects.toThrow();
      expect(acessosAoDestino).toBe(0);
    } finally {
      servidor.close();
    }
  });
});

describe('formatEvidencia do fluxo', () => {
  it('não imprime a assinatura inteira', async () => {
    const { kms, registro, fetchPagador } = setup();
    const resposta = await fetchPagador(URL_DA_AGENDA);
    registro.status = resposta.status;
    registro.dado = await resposta.text();
    const texto = formatEvidencia(registro).join('\n');
    const assinatura = (registro.pagamento?.payload as { signature: string }).signature;
    expect(texto).not.toContain(assinatura);
    expect(texto).toContain(`https://sepolia.basescan.org/tx/${HASH}`);
    expect(texto).toContain('"evento": "Show"');
    expect(isCompraLiquidada(registro, kms.endereco)).toBe(true);
  });
});
