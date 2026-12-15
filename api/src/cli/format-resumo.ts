import { formatUsdc } from 'buyer/src/teto.js';
import { cleanLinha, cleanTexto } from './clean-texto.js';
import type { Resumo } from './cliente.js';

const HASH = /^0x[0-9a-f]{64}$/i;

const MARGEM = '│ ';
const LARGURA_MINIMA = 20;

export const LARGURA_PADRAO = 80;

function countColunas(caractere: string): number {
  return (caractere.codePointAt(0) ?? 0) < 0x300 ? 1 : 2;
}

function wrapLinha(linha: string, maximo: number): string[] {
  const partes: string[] = [];
  let atual: string[] = [];
  let colunas = 0;
  for (const caractere of linha) {
    const largura = countColunas(caractere);
    if (colunas + largura > maximo) {
      const espaco = atual.lastIndexOf(' ') + 1;
      const corte = espaco > 0 ? espaco : atual.length;
      partes.push(atual.slice(0, corte).join(''));
      atual = atual.slice(corte);
      colunas = atual.reduce((total, item) => total + countColunas(item), 0);
    }
    atual.push(caractere);
    colunas += largura;
  }
  return [...partes, atual.join('')];
}

export function formatResposta(resposta: string, largura: number): string {
  const maximo = Math.max(largura, LARGURA_MINIMA) - 2 * MARGEM.length;
  const linhas = cleanTexto(resposta)
    .split('\n')
    .flatMap((linha) => wrapLinha(linha, maximo));
  return ['Agente:', ...linhas.map((linha) => `${MARGEM}${linha}`)].join('\n');
}

export function formatResumo(resumo: Resumo): string {
  const { teto, gastoConfirmado, reservado, disponivel, compras, avisos } = resumo;
  return [
    'Resumo da tarefa:',
    ...(compras.length === 0 ? ['- Nenhuma compra registrada.'] : []),
    ...compras.flatMap(({ rota, valor, estado, hash }) => [
      `- ${cleanLinha(rota)}: ${formatUsdc(valor)} USDC, ${cleanLinha(estado)}`,
      ...(hash !== undefined && HASH.test(hash)
        ? [`  https://sepolia.basescan.org/tx/${hash}`]
        : []),
    ]),
    `Teto ${formatUsdc(teto)} USDC: ${formatUsdc(gastoConfirmado)} gasto confirmado, ${formatUsdc(reservado)} reservado, ${formatUsdc(disponivel)} disponível.`,
    ...avisos.map((aviso) => `Aviso: ${cleanLinha(aviso)}`),
  ].join('\n');
}
