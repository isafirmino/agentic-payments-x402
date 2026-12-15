export const CASAS_DECIMAIS = 6;
export const TETO_PADRAO_TEXTO = '0,05';
export const TETO_PADRAO = 50_000n;
export const TETO_MAXIMO = 1_000_000n;

const FORMATO_DECIMAL = /^(\d+)(?:[.,](\d*))?$/;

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
  const partes = FORMATO_DECIMAL.exec(limpo);
  if (partes === null) {
    return {
      ok: false,
      erro: 'Formato inválido. Use apenas números com vírgula ou ponto, como "0,05".',
    };
  }

  const inteira = partes[1] ?? '0';
  const fracao = partes[2] ?? '';
  if (fracao.length > CASAS_DECIMAIS) {
    return { ok: false, erro: 'O teto aceita no máximo 6 casas decimais.' };
  }

  const unidades = BigInt(`${inteira}${fracao.padEnd(CASAS_DECIMAIS, '0')}`);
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
