import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  FetchError,
  JwkValidationError,
  JwksValidationError,
  JwtBaseError,
  JwtExpiredError,
} from 'aws-jwt-verify/error';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';
import type { JwksCache } from 'aws-jwt-verify/jwk';
import { z } from 'zod';

const BEARER = /^Bearer +([\w-]+\.[\w-]+\.[\w-]+)$/i;

const esquemaDoConteudo = z.object({
  sub: z.string().regex(/^[\w-]{1,128}$/),
  exp: z.number(),
});

export type MotivoDoToken = 'ausente' | 'vencido' | 'recusado' | 'chaves_indisponiveis';

export type ResultadoToken = { ok: true; usuarioId: string } | { ok: false; motivo: MotivoDoToken };

export type VerificadorDeToken = (autorizacao: string | undefined) => Promise<ResultadoToken>;

export interface OpcoesDoVerificador {
  userPoolId: string;
  clientId: string;
  jwksCache?: JwksCache;
}

function classifyFalha(erro: unknown): MotivoDoToken {
  if (erro instanceof JwtExpiredError) {
    return 'vencido';
  }
  const falhaNasChaves =
    erro instanceof FetchError ||
    erro instanceof JwksValidationError ||
    erro instanceof JwkValidationError;
  return erro instanceof JwtBaseError && !falhaNasChaves ? 'recusado' : 'chaves_indisponiveis';
}

export function createVerificador({
  userPoolId,
  clientId,
  jwksCache = new SimpleJwksCache(),
}: OpcoesDoVerificador): VerificadorDeToken {
  const verificador = CognitoJwtVerifier.create(
    { userPoolId, clientId, tokenUse: 'access' },
    { jwksCache },
  );
  return async (autorizacao) => {
    if (autorizacao === undefined || autorizacao === '') {
      return { ok: false, motivo: 'ausente' };
    }
    const token = BEARER.exec(autorizacao)?.[1];
    if (token === undefined) {
      return { ok: false, motivo: 'recusado' };
    }
    try {
      const conteudo = esquemaDoConteudo.safeParse(await verificador.verify(token));
      return conteudo.success
        ? { ok: true, usuarioId: conteudo.data.sub }
        : { ok: false, motivo: 'recusado' };
    } catch (erro) {
      return { ok: false, motivo: classifyFalha(erro) };
    }
  };
}
