export const CASAS_DECIMAIS = 6;
export const TETO_PADRAO_TEXTO = '0,05';
export const TETO_PADRAO = 50_000n;
export const TETO_MAXIMO = 1_000_000n;

const DECIMAL = /^(\d{1,7})(?:[.,](\d{1,6}))?$/;
const MILHAR_AMBIGUO = /^0*[1-9]\d*[.,]\d{3}$/;
const TAMANHO_MAXIMO_DO_TEXTO = 16;

export type ResultadoDoTeto = { ok: true; unidades: bigint } | { ok: false; erro: string };

export function parseTeto(texto: string): ResultadoDoTeto {
  const limpo = texto.trim();
  if (limpo.length === 0) {
    return {
      ok: false,
      erro: 'Informe um teto entre 0,00 e 1,00 USDC (por exemplo, "0,05").',
    };
  }
  if (limpo.startsWith('-')) {
    return { ok: false, erro: 'O teto não pode ser negativo.' };
  }
  const encontrado =
    limpo.length > TAMANHO_MAXIMO_DO_TEXTO || MILHAR_AMBIGUO.test(limpo)
      ? null
      : DECIMAL.exec(limpo);
  if (encontrado === null) {
    return {
      ok: false,
      erro: 'Teto inválido: use um número decimal com ponto ou vírgula e até 6 casas, como 0,05.',
    };
  }

  const inteira = encontrado[1] ?? '0';
  const fracao = (encontrado[2] ?? '').padEnd(CASAS_DECIMAIS, '0');
  const unidades = BigInt(inteira) * 10n ** BigInt(CASAS_DECIMAIS) + BigInt(fracao);
  if (unidades > TETO_MAXIMO) {
    return { ok: false, erro: 'Teto acima do máximo de 1,00 USDC por tarefa (ADR 0001).' };
  }

  return { ok: true, unidades };
}

export function formatUsdc(unidades: bigint): string {
  const negativo = unidades < 0n;
  const absoluto = negativo ? -unidades : unidades;
  const escala = 1_000_000n;
  const inteiro = absoluto / escala;
  const resto = (absoluto % escala).toString().padStart(CASAS_DECIMAIS, '0');
  const fracao = resto.replace(/0+$/, '').padEnd(2, '0');
  return `${negativo ? '-' : ''}${inteiro.toString()},${fracao}`;
}
