import { createHash } from 'node:crypto';

const BYTES_ALEATORIOS = 32;

export type GerarAleatorio = (bytes: number) => Buffer;

export interface Segredos {
  verificador: string;
  desafio: string;
  state: string;
}

export function createSegredos(gerarAleatorio: GerarAleatorio): Segredos {
  const verificador = gerarAleatorio(BYTES_ALEATORIOS).toString('base64url');
  return {
    verificador,
    desafio: createHash('sha256').update(verificador).digest('base64url'),
    state: gerarAleatorio(BYTES_ALEATORIOS).toString('base64url'),
  };
}
