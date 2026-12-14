export const TETO_PADRAO = 50_000n;
export const TETO_MAXIMO = 1_000_000n;
export const CASAS_DO_USDC = 6;

const DECIMAL = /^(\d{1,7})(?:[.,](\d{1,6}))?$/;
const MILHAR_AMBIGUO = /^0*[1-9]\d*[.,]\d{3}$/;

export type ResultadoTeto = { ok: true; unidades: bigint } | { ok: false; erro: string };

export function parseTeto(texto: string): ResultadoTeto {
  const limpo = texto.trim();
  const encontrado = limpo.length > 16 || MILHAR_AMBIGUO.test(limpo) ? null : DECIMAL.exec(limpo);
  if (encontrado === null) {
    return {
      ok: false,
      erro: 'Teto inválido: use um número decimal com ponto ou vírgula e até 6 casas, como 0,05.',
    };
  }
  const inteiro = encontrado[1] ?? '0';
  const fracao = (encontrado[2] ?? '').padEnd(CASAS_DO_USDC, '0');
  const unidades = BigInt(inteiro) * 10n ** BigInt(CASAS_DO_USDC) + BigInt(fracao);
  if (unidades > TETO_MAXIMO) {
    return { ok: false, erro: 'Teto acima do máximo de 1,00 USDC por tarefa (ADR 0001).' };
  }
  return { ok: true, unidades };
}

export function formatUsdc(unidades: bigint): string {
  const sinal = unidades < 0n ? '-' : '';
  const absoluto = unidades < 0n ? -unidades : unidades;
  const base = 10n ** BigInt(CASAS_DO_USDC);
  const fracao = (absoluto % base).toString().padStart(CASAS_DO_USDC, '0').replace(/0+$/, '');
  return `${sinal}${(absoluto / base).toString()},${fracao.padEnd(2, '0')}`;
}
