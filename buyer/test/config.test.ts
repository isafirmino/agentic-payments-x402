import { describe, expect, it } from 'vitest';
import {
  ALIAS_DA_CHAVE,
  NOME_DA_ROLE,
  NOME_DA_TABELA,
  REGIAO,
  RPC_PADRAO,
  loadConfig,
} from '../src/config.js';

const ENDERECO = '0x1111111111111111111111111111111111111111';
const BASE = { SELLER_PAY_TO: ENDERECO };
const ERRO_URL =
  'SELLER_URL precisa ser uma URL https, ou http só para localhost, sem caminho, usuário, senha, query ou fragmento.';

describe('constantes', () => {
  it('fixam a região do ADR 0009 e os nomes da chave e da role criadas pelo infra', () => {
    expect(REGIAO).toBe('us-east-1');
    expect(ALIAS_DA_CHAVE).toBe('alias/agentic-payments-buyer');
    expect(NOME_DA_ROLE).toBe('AgenticPayments-Pagamento');
    expect(NOME_DA_TABELA).toBe('AgenticPayments-Orcamento');
  });
});

describe('loadConfig', () => {
  it('aceita a configuração mínima e usa o seller local', () => {
    expect(loadConfig(BASE)).toEqual({
      ok: true,
      config: {
        payTo: ENDERECO,
        sellerUrl: 'http://localhost:3000',
        rpcUrl: 'https://sepolia.base.org',
      },
    });
  });

  it('trata SELLER_URL vazio como ausente', () => {
    const resultado = loadConfig({ ...BASE, SELLER_URL: '' });
    expect(resultado.ok && resultado.config.sellerUrl).toBe('http://localhost:3000');
  });

  it.each([
    ['vazio, como ausente', '', 'https://sepolia.base.org'],
    [
      'de outro provedor, com chave no caminho',
      'https://rpc.exemplo/v2/chave',
      'https://rpc.exemplo/v2/chave',
    ],
  ])('aceita BASE_SEPOLIA_RPC_URL %s', (_caso, url, esperado) => {
    const resultado = loadConfig({ ...BASE, BASE_SEPOLIA_RPC_URL: url });
    expect(resultado.ok && resultado.config.rpcUrl).toBe(esperado);
  });

  it.each([
    ['http', 'http://rpc.exemplo'],
    ['com usuário e senha', 'https://eu:senha@rpc.exemplo'],
    ['com fragmento', 'https://rpc.exemplo/#x'],
    ['texto qualquer', 'rpc'],
  ])('recusa BASE_SEPOLIA_RPC_URL %s', (_caso, url) => {
    expect(loadConfig({ ...BASE, BASE_SEPOLIA_RPC_URL: url })).toEqual({
      ok: false,
      erros: ['BASE_SEPOLIA_RPC_URL precisa ser uma URL https, sem usuário, senha ou fragmento.'],
    });
  });

  it('publica o payTo com checksum EIP-55', () => {
    const minusculas = '0x52908400098527886e0f7030069857d2e4169ee7';
    const resultado = loadConfig({ ...BASE, SELLER_PAY_TO: minusculas });
    expect(resultado.ok && resultado.config.payTo).toBe(
      '0x52908400098527886E0F7030069857D2E4169EE7',
    );
  });

  it.each([
    ['https://seller.exemplo.com', 'https://seller.exemplo.com'],
    ['https://seller.exemplo.com/', 'https://seller.exemplo.com'],
    ['http://127.0.0.1:3000', 'http://127.0.0.1:3000'],
    ['http://[::1]:3000', 'http://[::1]:3000'],
    ['HTTP://LOCALHOST:3000', 'http://localhost:3000'],
  ])('aceita SELLER_URL %s', (url, esperado) => {
    const resultado = loadConfig({ ...BASE, SELLER_URL: url });
    expect(resultado.ok && resultado.config.sellerUrl).toBe(esperado);
  });

  it.each([
    ['http fora de localhost', 'http://seller.exemplo.com'],
    ['http com localhost como subdomínio', 'http://localhost.exemplo.com'],
    ['outro protocolo', 'ftp://localhost'],
    ['texto qualquer', 'seller'],
    ['com caminho', 'https://seller.exemplo.com/api'],
    ['com usuário', 'https://eu@seller.exemplo.com'],
    ['com senha', 'https://:senha@seller.exemplo.com'],
    ['http com localhost como usuário', 'http://localhost@seller.exemplo.com'],
    ['http com localhost e porta como usuário', 'http://localhost:3000@seller.exemplo.com'],
    ['http com localhost terminado em ponto', 'http://localhost.:3000'],
    ['http com IPv4 mapeado em IPv6', 'http://[::ffff:127.0.0.1]:3000'],
    ['com query', 'https://seller.exemplo.com/?x=1'],
    ['com fragmento', 'https://seller.exemplo.com/#x'],
  ])('recusa SELLER_URL %s', (_caso, url) => {
    expect(loadConfig({ ...BASE, SELLER_URL: url })).toEqual({ ok: false, erros: [ERRO_URL] });
  });

  it.each([
    ['ausente', undefined, 'SELLER_PAY_TO é obrigatório.'],
    ['curto', '0x1234', 'SELLER_PAY_TO precisa ser um endereço EVM'],
    ['nulo', '0x' + '0'.repeat(40), 'SELLER_PAY_TO não pode ser o endereço nulo.'],
    [
      'com checksum inválido',
      '0x52908400098527886E0F7030069857D2E4169Ee7',
      'checksum EIP-55 inválido',
    ],
  ])('recusa SELLER_PAY_TO %s', (_caso, endereco, mensagem) => {
    const resultado = loadConfig({ SELLER_PAY_TO: endereco });
    expect(!resultado.ok && resultado.erros).toEqual([expect.stringContaining(mensagem)]);
  });

  it('reúne todos os erros de uma vez', () => {
    const resultado = loadConfig({ SELLER_URL: 'http://seller.exemplo.com' });
    expect(!resultado.ok && resultado.erros).toHaveLength(2);
  });

  it('exige SELLER_URL quando rodando na AWS Lambda', () => {
    const semSeller = loadConfig({ ...BASE, AWS_LAMBDA_FUNCTION_NAME: 'AgenticPayments-Buyer' });
    expect(semSeller).toEqual({
      ok: false,
      erros: ['SELLER_URL é obrigatório na AWS Lambda.'],
    });
    const comSeller = loadConfig({
      ...BASE,
      AWS_LAMBDA_FUNCTION_NAME: 'AgenticPayments-Buyer',
      SELLER_URL: 'https://seller.exemplo.com/',
    });
    expect(comSeller).toEqual({
      ok: true,
      config: {
        payTo: BASE.SELLER_PAY_TO,
        sellerUrl: 'https://seller.exemplo.com',
        rpcUrl: RPC_PADRAO,
      },
    });
  });
});
