import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ATIVO_USDC,
  NOME_EIP712,
  PRAZO_MAXIMO_SEGUNDOS,
  REDE,
  VALOR_MAXIMO_UNIDADES,
  VERSAO_EIP712,
} from '../src/validate-oferta.js';
import { NOME_DA_TABELA } from '../src/config.js';

const OFERTAS_DO_SELLER = readFileSync(
  new URL('../../seller/src/ofertas.ts', import.meta.url),
  'utf8',
);
const ORCAMENTO_DO_INFRA = readFileSync(
  new URL('../../infra/lib/orcamento.ts', import.meta.url),
  'utf8',
);
const X402_DO_SELLER = readFileSync(new URL('../../seller/src/x402.ts', import.meta.url), 'utf8');

describe('consistência com o catálogo do seller', () => {
  it('usa a mesma rede, o mesmo ativo e o mesmo domínio EIP-712', () => {
    expect(OFERTAS_DO_SELLER).toContain(`export const REDE = '${REDE}';`);
    expect(OFERTAS_DO_SELLER).toContain(`endereco: '${ATIVO_USDC}',`);
    expect(OFERTAS_DO_SELLER).toContain(`nomeEip712: '${NOME_EIP712}',`);
    expect(OFERTAS_DO_SELLER).toContain(`versaoEip712: '${VERSAO_EIP712}',`);
  });

  it('limita cada compra ao maior preço do catálogo', () => {
    const precos = [...OFERTAS_DO_SELLER.matchAll(/precoUnidades: ([\d_]+),/g)].map((m) =>
      BigInt((m[1] ?? '').replaceAll('_', '')),
    );
    expect(precos).toHaveLength(3);
    expect(VALOR_MAXIMO_UNIDADES).toBe(precos.reduce((a, b) => (a > b ? a : b)));
  });

  it('aceita exatamente o prazo que o seller anuncia', () => {
    expect(X402_DO_SELLER).toContain(
      `export const PRAZO_DO_PAGAMENTO_SEGUNDOS = ${String(PRAZO_MAXIMO_SEGUNDOS)};`,
    );
    expect(X402_DO_SELLER).toContain('maxTimeoutSeconds: PRAZO_DO_PAGAMENTO_SEGUNDOS,');
  });
});

describe('consistência com o infra', () => {
  it('usa o mesmo nome da tabela do orçamento', () => {
    expect(ORCAMENTO_DO_INFRA).toContain(`export const NOME_DA_TABELA = '${NOME_DA_TABELA}';`);
  });
});
