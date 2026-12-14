import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import type { PaymentRequired } from '@x402/core/types';
import { verifyTypedData } from 'viem';
import { describe, expect, it } from 'vitest';
import { createClientePagador, createFetchSemRedirecionar } from '../src/cliente.js';
import type { CompraConcluida } from '../src/cliente.js';
import { createFetchRegistrado, createRegistro, formatEvidencia } from '../src/evidencia.js';
import { FalhaDoOrcamentoError, OrcamentoRecusadoError } from '../src/reserva.js';
import { AssinaturaRecusadaError, FalhaDaCarteiraError } from '../src/signer.js';
import { OfertaRecusadaError } from '../src/validate-oferta.js';
import { KEY_ARN, createErroAws, createKmsAssinaturaFalso, createOrcamentoFalso } from './apoio.js';
import type { OrcamentoFalso } from './apoio.js';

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
    orcamento: createOrcamentoFalso(1_000_000),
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
      orcamento: createOrcamentoFalso(1_000_000),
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
      orcamento: createOrcamentoFalso(1_000_000),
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
      orcamento: createOrcamentoFalso(1_000_000),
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
      orcamento: createOrcamentoFalso(1_000_000),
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
      orcamento: createOrcamentoFalso(1_000_000),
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
    const { registro, fetchPagador } = setup();
    const resposta = await fetchPagador(URL_DA_AGENDA);
    registro.status = resposta.status;
    registro.dado = await resposta.text();
    const texto = formatEvidencia(registro).join('\n');
    const assinatura = (registro.pagamento?.payload as { signature: string }).signature;
    expect(texto).not.toContain(assinatura);
    expect(texto).toContain(`https://sepolia.basescan.org/tx/${HASH}`);
    expect(texto).toContain('"evento": "Show"');
  });
});

describe('orçamento no cliente pagador', () => {
  function setupComOrcamento(orcamento: OrcamentoFalso, seller = createSellerFalso()) {
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento,
      fetch: seller.fetch,
    });
    return { kms, fetchPagador, seller };
  }

  it('reserva antes de assinar, grava o nonce e deixa incerta quando a blockchain não mostra o uso', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { kms, fetchPagador, seller } = setupComOrcamento(orcamento);
    expect((await fetchPagador(URL_DA_AGENDA)).status).toBe(200);
    expect(kms.pedidos).toHaveLength(1);
    const { payload } = decodePaymentSignatureHeader(
      seller.pedidos[1]?.headers.get('PAYMENT-SIGNATURE') ?? '',
    );
    const { authorization } = payload as { authorization: { nonce: string; validBefore: string } };
    expect(orcamento.listReservas()).toEqual([
      expect.objectContaining({
        rota: 'agenda',
        valor: 10_000,
        estado: 'incerta',
        nonce: authorization.nonce,
        validBefore: Number(authorization.validBefore),
      }) as unknown,
    ]);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 40_000, reservado: 10_000 });
  });

  it('só usa leitura, consulta, atualização e transação com atualizações na tabela', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador } = setupComOrcamento(orcamento);
    await fetchPagador(URL_DA_AGENDA);
    expect(new Set(orcamento.comandos.map((c) => c.tipo))).toEqual(
      new Set(['Query', 'Get', 'TransactWrite', 'Update']),
    );
    for (const comando of orcamento.comandos.filter((c) => c.tipo === 'TransactWrite')) {
      const itens = (comando.entrada as { TransactItems: Record<string, unknown>[] }).TransactItems;
      expect(itens.every((item) => Object.keys(item).join() === 'Update')).toBe(true);
    }
  });

  it.each<[string, number, string]>([
    ['teto zero', 0, 'compras_desativadas'],
    ['saldo menor que o preço', 5_000, 'saldo_insuficiente'],
  ])('recusa com %s sem chamar o KMS', async (_caso, teto, motivo) => {
    const orcamento = createOrcamentoFalso(teto);
    const { kms, fetchPagador } = setupComOrcamento(orcamento);
    const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(OrcamentoRecusadoError);
    expect((erro as OrcamentoRecusadoError).motivo).toBe(motivo);
    expect(kms.pedidos).toHaveLength(0);
    expect(orcamento.listReservas()).toEqual([]);
  });

  it('recusa uma tarefa inexistente sem chamar o KMS', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento: {
        dynamo: orcamento.dynamo,
        tarefaId: '7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d',
        consulta: orcamento.consulta,
      },
      fetch: createSellerFalso().fetch,
    });
    const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
    expect((erro as OrcamentoRecusadoError).motivo).toBe('tarefa_inexistente');
    expect(kms.pedidos).toHaveLength(0);
  });

  it('não reserva uma oferta adulterada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { kms, fetchPagador } = setupComOrcamento(
      orcamento,
      createSellerFalso(buildPaymentRequired({ amount: '30000' })),
    );
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toBeInstanceOf(OfertaRecusadaError);
    expect(orcamento.comandos.map((c) => c.tipo)).not.toContain('TransactWrite');
    expect(kms.pedidos).toHaveLength(0);
  });

  it('libera a reserva na hora quando o KMS nega a assinatura', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { kms, fetchPagador } = setupComOrcamento(orcamento);
    const negado = new Error('not authorized');
    negado.name = 'AccessDeniedException';
    kms.falha = negado;
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toBeInstanceOf(FalhaDaCarteiraError);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'liberada' });
  });

  it('libera a reserva na hora quando o signer recusa depois da reserva', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const kms = createKmsAssinaturaFalso();
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento,
      fetch: createSellerFalso().fetch,
      agora: () => Math.floor(Date.now() / 1000) - 3_600,
    });
    const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(AssinaturaRecusadaError);
    expect((erro as AssinaturaRecusadaError).recusa.motivo).toBe('prazo');
    expect(kms.pedidos).toHaveLength(0);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 50_000, reservado: 0 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'liberada' });
  });

  it('não assina e libera a reserva quando o nonce não pode ser gravado', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { kms, fetchPagador } = setupComOrcamento(orcamento);
    const falha = new Error('x');
    falha.name = 'ThrottlingException';
    orcamento.falhas.Update = falha;
    const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(FalhaDoOrcamentoError);
    expect(erro).toMatchObject({
      motivo: 'falha_de_acesso',
      message: 'Falha ao acessar a tabela do orçamento (ThrottlingException).',
    });
    expect(kms.pedidos).toHaveLength(0);
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'liberada' });
  });

  it('avisa quando a liberação falha e mantém o erro original da compra', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const kms = createKmsAssinaturaFalso();
    const avisos: string[] = [];
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento,
      fetch: createSellerFalso().fetch,
      aoAvisar: (erro) => avisos.push(erro),
    });
    const negado = new Error('not authorized');
    negado.name = 'AccessDeniedException';
    kms.falha = negado;
    const original = orcamento.dynamo.send.bind(orcamento.dynamo);
    let transacoes = 0;
    orcamento.dynamo.send = ((comando: { constructor: { name: string } }) => {
      if (comando.constructor.name === 'TransactWriteCommand' && (transacoes += 1) === 2) {
        const erro = new Error('x');
        erro.name = 'ExpiredTokenException';
        return Promise.reject(erro);
      }
      return (original as (c: unknown) => Promise<unknown>)(comando);
    }) as typeof orcamento.dynamo.send;
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toBeInstanceOf(FalhaDaCarteiraError);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(
      /^A reserva [0-9a-f-]{36} não foi liberada e prende 10000 unidades até a conferência: A sessão AWS expirou/,
    );
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'pendente' });
  });

  it('dá falha do orçamento, e não recusa, quando a tabela está inacessível', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const negado = new Error('x');
    negado.name = 'AccessDeniedException';
    orcamento.falhas.Get = negado;
    const { kms, fetchPagador } = setupComOrcamento(orcamento);
    const erro: unknown = await fetchPagador(URL_DA_AGENDA).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(FalhaDoOrcamentoError);
    expect((erro as FalhaDoOrcamentoError).motivo).toBe('falha_de_acesso');
    expect(kms.pedidos).toHaveLength(0);
  });

  it('mantém a reserva, como incerta, quando a falha vem depois da assinatura', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const valido = createSellerFalso();
    const { kms, fetchPagador } = setupComOrcamento(orcamento, {
      pedidos: [],
      fetch: (entrada, init) => {
        const pedido = new Request(entrada, init);
        return pedido.headers.get('PAYMENT-SIGNATURE') === null
          ? valido.fetch(pedido)
          : Promise.reject(new TypeError('fetch failed'));
      },
    });
    await expect(fetchPagador(URL_DA_AGENDA)).rejects.toThrow();
    expect(kms.pedidos).toHaveLength(1);
    expect(orcamento.getTarefa()).toMatchObject({ disponivel: 40_000, reservado: 10_000 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'incerta' });
    expect(orcamento.blockchain.consultas).toEqual([]);
  });

  it('com teto 0,03 compra a bilheteria e recusa a mobilidade sem chamar o KMS', async () => {
    const orcamento = createOrcamentoFalso(30_000);
    const kms = createKmsAssinaturaFalso();
    const bilheteria = createSellerFalso(buildPaymentRequired({ amount: '30000' }));
    const mobilidade = createSellerFalso(buildPaymentRequired({ amount: '20000' }));
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento,
      fetch: (entrada, init) => {
        const pedido = new Request(entrada, init);
        return pedido.url.includes('/bilheteria/')
          ? bilheteria.fetch(pedido)
          : mobilidade.fetch(pedido);
      },
    });
    expect((await fetchPagador('http://localhost:3000/bilheteria/cotacoes')).status).toBe(200);
    const erro: unknown = await fetchPagador(
      'http://localhost:3000/mobilidade/tempo-de-trajeto',
    ).catch((e: unknown) => e);
    expect((erro as OrcamentoRecusadoError).motivo).toBe('saldo_insuficiente');
    expect(kms.pedidos).toHaveLength(1);
  });
});

describe('confirmação pela blockchain no cliente pagador', () => {
  const HASH_REAL = `0x${'cd'.repeat(32)}` as const;

  function getNonce(pedido: Request): string {
    const { payload } = decodePaymentSignatureHeader(pedido.headers.get('PAYMENT-SIGNATURE') ?? '');
    return (payload as { authorization: { nonce: string } }).authorization.nonce;
  }

  function setupLiquidando(
    orcamento: OrcamentoFalso,
    { liquidar = true, seller = createSellerFalso() } = {},
  ) {
    const kms = createKmsAssinaturaFalso();
    const avisos: string[] = [];
    const compras: CompraConcluida[] = [];
    const fetchPagador = createClientePagador({
      kms,
      carteira: { endereco: kms.endereco, keyId: KEY_ARN },
      payTo: PAY_TO,
      sellerUrl: 'http://localhost:3000',
      orcamento,
      fetch: (entrada, init) => {
        const pedido = new Request(entrada, init);
        if (liquidar && pedido.headers.get('PAYMENT-SIGNATURE') !== null) {
          orcamento.blockchain.usadas.set(getNonce(pedido), HASH_REAL);
        }
        return seller.fetch(pedido);
      },
      aoAvisar: (mensagem) => avisos.push(mensagem),
      aoConcluirCompra: (compra) => compras.push(compra),
    });
    return { kms, fetchPagador, avisos, compras };
  }

  it('confirma o gasto e grava o hash lido da blockchain, não o declarado pelo seller', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador, compras, avisos } = setupLiquidando(orcamento);
    expect((await fetchPagador(URL_DA_AGENDA)).status).toBe(200);
    expect(orcamento.getTarefa()).toMatchObject({
      disponivel: 40_000,
      reservado: 0,
      gastoConfirmado: 10_000,
    });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'confirmada', hash: HASH_REAL });
    expect(orcamento.blockchain.pedidosDeHash[0]?.candidato).toBe(HASH);
    expect(compras).toEqual([
      expect.objectContaining({
        rota: 'agenda',
        valor: 10_000n,
        estado: 'confirmada',
        hash: HASH_REAL,
      }),
    ]);
    expect(avisos).toEqual([]);
  });

  it('não confirma quando o seller declara sucesso e a autorização não foi usada', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador, compras } = setupLiquidando(orcamento, { liquidar: false });
    await fetchPagador(URL_DA_AGENDA);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 10_000, gastoConfirmado: 0 });
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'incerta' });
    expect(orcamento.listReservas()[0]?.hash).toBeUndefined();
    expect(compras[0]?.estado).toBe('incerta');
  });

  it('deixa incerta e avisa quando a consulta à blockchain falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.blockchain.falhaDoEstado = 'Falha ao consultar a Base Sepolia (TimeoutError).';
    const { fetchPagador, avisos } = setupLiquidando(orcamento);
    await fetchPagador(URL_DA_AGENDA);
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'incerta' });
    expect(avisos).toEqual([
      'Sucesso declarado pelo seller ainda sem prova na blockchain: Falha ao consultar a Base Sepolia (TimeoutError).',
    ]);
  });

  it('confirma com o hash pendente quando a busca do hash falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    orcamento.blockchain.falhaDoHash = 'Falha ao consultar a Base Sepolia (HttpRequestError).';
    const { fetchPagador, avisos, compras } = setupLiquidando(orcamento);
    await fetchPagador(URL_DA_AGENDA);
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'confirmada' });
    expect(orcamento.listReservas()[0]?.hash).toBeUndefined();
    expect(compras[0]).not.toHaveProperty('hash');
    expect(avisos[0]).toMatch(/foi confirmada com o hash pendente/);
  });

  it.each<[string, (resposta: Response) => Response]>([
    ['402 depois de pagar', () => new Response('{}', { status: 402 })],
    ['200 sem PAYMENT-RESPONSE', () => new Response('{}', { status: 200 })],
    [
      'PAYMENT-RESPONSE ilegível',
      () => new Response('{}', { status: 200, headers: { 'PAYMENT-RESPONSE': '%%%' } }),
    ],
    [
      'PAYMENT-RESPONSE sem sucesso',
      () =>
        new Response('{}', {
          status: 200,
          headers: {
            'PAYMENT-RESPONSE': encodePaymentResponseHeader({
              success: false,
              transaction: '',
              network: 'eip155:84532',
            }),
          },
        }),
    ],
  ])('deixa incerta sem consultar a blockchain com %s', async (_caso, responder) => {
    const orcamento = createOrcamentoFalso(50_000);
    const valido = createSellerFalso();
    const { fetchPagador } = setupLiquidando(orcamento, {
      seller: {
        pedidos: [],
        fetch: async (entrada, init) => {
          const pedido = new Request(entrada, init);
          const resposta = await valido.fetch(pedido);
          return pedido.headers.get('PAYMENT-SIGNATURE') === null ? resposta : responder(resposta);
        },
      },
    });
    await fetchPagador(URL_DA_AGENDA).catch(() => undefined);
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'incerta' });
    expect(orcamento.blockchain.consultas).toEqual([]);
    expect(orcamento.getTarefa()).toMatchObject({ reservado: 10_000, gastoConfirmado: 0 });
  });

  it('confere as reservas vencidas antes de reservar e devolve o saldo da não usada', async () => {
    const orcamento = createOrcamentoFalso(10_000);
    const primeira = setupLiquidando(orcamento, { liquidar: false });
    await primeira.fetchPagador(URL_DA_AGENDA);
    const reserva = orcamento.listReservas()[0];
    if (reserva === undefined) {
      throw new Error('reserva ausente');
    }
    reserva.validBefore = Math.floor(Date.now() / 1000) - 120;
    const segunda = setupLiquidando(orcamento);
    expect((await segunda.fetchPagador(URL_DA_AGENDA)).status).toBe(200);
    expect(orcamento.listReservas().map((item) => item.estado)).toEqual(['liberada', 'confirmada']);
    expect(orcamento.getTarefa()).toMatchObject({
      disponivel: 0,
      reservado: 0,
      gastoConfirmado: 10_000,
    });
  });

  it('avisa e segue com a reserva quando a conferência anterior não consegue listar', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const negado = new Error('x');
    negado.name = 'AccessDeniedException';
    orcamento.falhas.Query = negado;
    const { fetchPagador, avisos } = setupLiquidando(orcamento);
    expect((await fetchPagador(URL_DA_AGENDA)).status).toBe(200);
    expect(avisos[0]).toMatch(/^Conferência das reservas não concluída:/);
  });

  it('avisa e mantém pendente quando não consegue marcar a reserva como incerta', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador, avisos, compras } = setupLiquidando(orcamento, { liquidar: false });
    const original = orcamento.dynamo.send.bind(orcamento.dynamo);
    let atualizacoes = 0;
    orcamento.dynamo.send = ((comando: { constructor: { name: string } }) => {
      if (comando.constructor.name === 'UpdateCommand' && (atualizacoes += 1) === 2) {
        const erro = new Error('x');
        erro.name = 'ExpiredTokenException';
        return Promise.reject(erro);
      }
      return (original as (c: unknown) => Promise<unknown>)(comando);
    }) as typeof orcamento.dynamo.send;
    await fetchPagador(URL_DA_AGENDA);
    expect(avisos[0]).toMatch(
      /^A reserva [0-9a-f-]{36} não foi marcada como incerta e está pendente: A sessão AWS expirou/,
    );
    expect(compras[0]?.estado).toBe('pendente');
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'pendente' });
  });

  it('avisa quando o uso foi provado mas a confirmação falha', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador, avisos, compras } = setupLiquidando(orcamento);
    const original = orcamento.dynamo.send.bind(orcamento.dynamo);
    let transacoes = 0;
    orcamento.dynamo.send = ((comando: { constructor: { name: string } }) => {
      if (comando.constructor.name === 'TransactWriteCommand' && (transacoes += 1) === 2) {
        const erro = new Error('x');
        erro.name = 'ExpiredTokenException';
        return Promise.reject(erro);
      }
      return (original as (c: unknown) => Promise<unknown>)(comando);
    }) as typeof orcamento.dynamo.send;
    await fetchPagador(URL_DA_AGENDA);
    expect(avisos[0]).toMatch(/foi usada na blockchain, mas não foi confirmada/);
    expect(compras[0]?.estado).toBe('pendente');
    expect(orcamento.listReservas()[0]).toMatchObject({ estado: 'pendente' });
  });

  it('não avisa quando outra conferência já confirmou a reserva', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const { fetchPagador, avisos, compras } = setupLiquidando(orcamento);
    const original = orcamento.dynamo.send.bind(orcamento.dynamo);
    let transacoes = 0;
    orcamento.dynamo.send = ((comando: { constructor: { name: string } }) => {
      if (comando.constructor.name === 'TransactWriteCommand' && (transacoes += 1) === 2) {
        const reserva = orcamento.listReservas()[0];
        if (reserva !== undefined) {
          reserva.estado = 'confirmada';
        }
        return Promise.reject(createErroAws('ConditionalCheckFailedException'));
      }
      return (original as (c: unknown) => Promise<unknown>)(comando);
    }) as typeof orcamento.dynamo.send;
    await fetchPagador(URL_DA_AGENDA);
    expect(avisos).toEqual([]);
    expect(compras[0]?.estado).toBe('confirmada');
  });

  it('não busca hashes de outras reservas antes de reservar', async () => {
    const orcamento = createOrcamentoFalso(50_000);
    const primeira = setupLiquidando(orcamento);
    orcamento.blockchain.falhaDoHash = 'Falha ao consultar a Base Sepolia (TimeoutError).';
    await primeira.fetchPagador(URL_DA_AGENDA);
    const pedidos = orcamento.blockchain.pedidosDeHash.length;
    orcamento.blockchain.falhaDoHash = undefined;
    await setupLiquidando(orcamento).fetchPagador(URL_DA_AGENDA);
    expect(orcamento.blockchain.pedidosDeHash).toHaveLength(pedidos + 1);
  });
});
