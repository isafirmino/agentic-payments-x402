import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const ENDERECO = '0x1111111111111111111111111111111111111111';

describe('loadConfig', () => {
  it('aceita um endereço válido e usa o facilitador padrão', () => {
    expect(loadConfig({ SELLER_PAY_TO: ENDERECO })).toEqual({
      ok: true,
      config: { payTo: ENDERECO, facilitatorUrl: 'https://x402.org/facilitator', porta: 3000 },
    });
  });

  it('trata variáveis opcionais vazias como ausentes', () => {
    const resultado = loadConfig({ SELLER_PAY_TO: ENDERECO, FACILITATOR_URL: '', PORT: '' });
    expect(resultado.ok && resultado.config).toMatchObject({
      facilitatorUrl: 'https://x402.org/facilitator',
      porta: 3000,
    });
  });

  it('aceita uma porta configurada', () => {
    const resultado = loadConfig({ SELLER_PAY_TO: ENDERECO, PORT: '8080' });
    expect(resultado.ok && resultado.config.porta).toBe(8080);
  });

  it.each([['abc'], ['0'], ['70000'], ['3000.5']])('recusa PORT %s', (porta) => {
    const resultado = loadConfig({ SELLER_PAY_TO: ENDERECO, PORT: porta });
    expect(!resultado.ok && resultado.erros).toEqual([
      'PORT precisa ser um inteiro entre 1 e 65535.',
    ]);
  });

  it('aceita um facilitador https configurado', () => {
    const resultado = loadConfig({
      SELLER_PAY_TO: ENDERECO,
      FACILITATOR_URL: 'https://facilitador.exemplo.com',
    });
    expect(resultado.ok && resultado.config.facilitatorUrl).toBe('https://facilitador.exemplo.com');
  });

  it.each([
    ['ausente', {}, 'SELLER_PAY_TO é obrigatório.'],
    ['curto', { SELLER_PAY_TO: '0x1234' }, 'SELLER_PAY_TO precisa ser um endereço EVM'],
    ['sem 0x', { SELLER_PAY_TO: '1'.repeat(42) }, 'SELLER_PAY_TO precisa ser um endereço EVM'],
    [
      'nulo',
      { SELLER_PAY_TO: '0x' + '0'.repeat(40) },
      'SELLER_PAY_TO não pode ser o endereço nulo.',
    ],
  ])('recusa SELLER_PAY_TO %s', (_caso, env, mensagem) => {
    const resultado = loadConfig(env);
    expect(resultado.ok).toBe(false);
    expect(!resultado.ok && resultado.erros.join(' ')).toContain(mensagem);
  });

  it.each([['http://x402.org/facilitator'], ['nao-e-url']])('recusa FACILITATOR_URL %s', (url) => {
    const resultado = loadConfig({ SELLER_PAY_TO: ENDERECO, FACILITATOR_URL: url });
    expect(!resultado.ok && resultado.erros).toEqual([
      'FACILITATOR_URL precisa ser uma URL https.',
    ]);
  });
});
