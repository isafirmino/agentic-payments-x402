import { z } from 'zod';

export type GerarBytes = (tamanho: number) => Uint8Array;

export interface Segredos {
  readonly verificador: string;
  readonly desafio: string;
  readonly state: string;
}

export interface EstadoPendente {
  readonly verificador: string;
  readonly state: string;
}

export interface ArmazenamentoDeSessao {
  getItem: (chave: string) => string | null;
  setItem: (chave: string, valor: string) => void;
  removeItem: (chave: string) => void;
}

const CHAVE_PKCE = 'astra_autenticacao_pkce';
const TAMANHO_DOS_BYTES = 32;

const esquemaDoEstado = z.object({
  verificador: z.string().min(32).max(128),
  state: z.string().min(32).max(128),
});

function encodeBase64Url(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) {
    binario += String.fromCharCode(byte);
  }
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateBytesPadrao(tamanho: number): Uint8Array {
  const bytes = new Uint8Array(tamanho);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export async function createSegredos(
  gerarBytes: GerarBytes = generateBytesPadrao,
): Promise<Segredos> {
  const verificador = encodeBase64Url(gerarBytes(TAMANHO_DOS_BYTES));
  const state = encodeBase64Url(gerarBytes(TAMANHO_DOS_BYTES));
  const entrada = new TextEncoder().encode(verificador);
  const resumo = await globalThis.crypto.subtle.digest('SHA-256', entrada);
  const desafio = encodeBase64Url(new Uint8Array(resumo));
  return { verificador, desafio, state };
}

export function saveEstadoPendente(
  armazenamento: ArmazenamentoDeSessao,
  estado: EstadoPendente,
): void {
  armazenamento.setItem(CHAVE_PKCE, JSON.stringify(estado));
}

export function consumeEstadoPendente(armazenamento: ArmazenamentoDeSessao): EstadoPendente | null {
  let bruto: string | null;
  try {
    bruto = armazenamento.getItem(CHAVE_PKCE);
    armazenamento.removeItem(CHAVE_PKCE);
  } catch {
    return null;
  }
  if (bruto === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return null;
  }
  const analisado = esquemaDoEstado.safeParse(json);
  return analisado.success ? analisado.data : null;
}
