import { stripVTControlCharacters } from 'node:util';

export const TAMANHO_MAXIMO_DO_TEXTO = 20_000;
export const TAMANHO_MAXIMO_DA_LINHA = 300;

const QUEBRA_DE_LINHA = /\r\n?|[\p{Zl}\p{Zp}]/gu;
const CONTROLE = /(?!\n)[\p{Cc}\p{Bidi_Control}]/gu;

function limitTexto(texto: string, maximo: number): string {
  return texto.length > maximo ? `${texto.slice(0, maximo)}… (texto cortado)` : texto;
}

export function cleanTexto(texto: string): string {
  const limpo = stripVTControlCharacters(texto.replace(QUEBRA_DE_LINHA, '\n'))
    .replaceAll('\t', ' ')
    .replace(CONTROLE, '');
  return limitTexto(limpo, TAMANHO_MAXIMO_DO_TEXTO);
}

export function cleanLinha(texto: string): string {
  return limitTexto(cleanTexto(texto).replace(/\s+/g, ' ').trim(), TAMANHO_MAXIMO_DA_LINHA);
}
