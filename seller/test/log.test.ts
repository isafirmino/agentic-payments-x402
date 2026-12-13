import { describe, expect, it } from 'vitest';
import { getTransacao } from '../src/log.js';

function encode(valor: unknown): string {
  return Buffer.from(JSON.stringify(valor)).toString('base64');
}

describe('getTransacao', () => {
  it('extrai o hash da transação do PAYMENT-RESPONSE', () => {
    expect(getTransacao(encode({ success: true, transaction: '0xabc123' }))).toBe('0xabc123');
  });

  it.each([
    ['sem cabeçalho', null],
    ['base64 que não é JSON', Buffer.from('não é json').toString('base64')],
    ['JSON sem transação', encode({ success: true })],
    ['liquidação que falhou, mesmo com hash', encode({ success: false, transaction: '0xabc' })],
    ['JSON que não é objeto', encode('0xabc')],
    ['transação vazia', encode({ success: true, transaction: '' })],
    ['transação que não é hexadecimal', encode({ success: true, transaction: '<script>' })],
    ['transação que não é texto', encode({ success: true, transaction: 123 })],
  ])('ignora %s', (_caso, cabecalho) => {
    expect(getTransacao(cabecalho)).toBeUndefined();
  });
});
