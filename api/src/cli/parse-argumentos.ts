import { parseArgs } from 'node:util';
import { parseTeto } from 'buyer/src/teto.js';

export type ResultadoArgumentos = { ok: true; teto?: string } | { ok: false; erro: string };

const USO = 'Uso: npm run conversar -- [--teto 0,05]';

export function parseArgumentos(argumentos: string[]): ResultadoArgumentos {
  let teto: string | undefined;
  try {
    teto = parseArgs({ args: argumentos, options: { teto: { type: 'string' } } }).values.teto;
  } catch {
    return { ok: false, erro: USO };
  }
  if (teto === undefined) {
    return { ok: true };
  }
  const resultado = parseTeto(teto);
  return resultado.ok ? { ok: true, teto } : { ok: false, erro: resultado.erro };
}
