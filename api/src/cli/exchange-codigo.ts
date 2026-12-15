import { z } from 'zod';
import type { EnviarPedido } from './send-pedido.js';

const PRAZO_DA_TROCA_MS = 15_000;
const TAMANHO_MAXIMO_DA_TROCA = 64 * 1024;

const esquemaDaTroca = z.object({
  access_token: z
    .string()
    .max(8192)
    .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/),
  token_type: z.string().regex(/^bearer$/i),
});

export interface OpcoesDaTroca {
  urlDeLogin: string;
  clientId: string;
  codigo: string;
  verificador: string;
  endereco: string;
}

export type ResultadoDaTroca =
  { ok: true; token: string } | { ok: false; motivo: 'sem_resposta' | 'recusada' | 'invalida' };

export async function exchangeCodigo(
  enviar: EnviarPedido,
  { urlDeLogin, clientId, codigo, verificador, endereco }: OpcoesDaTroca,
): Promise<ResultadoDaTroca> {
  const resposta = await enviar({
    metodo: 'POST',
    url: `${urlDeLogin}/oauth2/token`,
    cabecalhos: { 'Content-Type': 'application/x-www-form-urlencoded' },
    corpo: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code: codigo,
      redirect_uri: endereco,
      code_verifier: verificador,
    }).toString(),
    prazoMs: PRAZO_DA_TROCA_MS,
    tamanhoMaximo: TAMANHO_MAXIMO_DA_TROCA,
  });
  if (!resposta.ok) {
    return { ok: false, motivo: 'sem_resposta' };
  }
  if (resposta.status !== 200) {
    return { ok: false, motivo: 'recusada' };
  }
  const corpo = esquemaDaTroca.safeParse(resposta.corpo);
  return corpo.success
    ? { ok: true, token: corpo.data.access_token }
    : { ok: false, motivo: 'invalida' };
}
