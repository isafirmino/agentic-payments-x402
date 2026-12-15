import { FetchError } from 'aws-jwt-verify/error';
import { describe, expect, it } from 'vitest';
import {
  AUTORIZACOES_RECUSADAS,
  EMISSOR,
  USUARIO,
  createJwksFalso,
  createToken,
  createVerificadorFalso,
} from './apoio.js';

describe('createVerificador', () => {
  it('aceita o access token e devolve o sub', async () => {
    const verificar = createVerificadorFalso();
    expect(await verificar(`Bearer ${createToken()}`)).toEqual({ ok: true, usuarioId: USUARIO });
  });

  it('aceita o esquema sem diferenciar maiúsculas', async () => {
    const verificar = createVerificadorFalso();
    expect(await verificar(`bearer ${createToken()}`)).toMatchObject({ ok: true });
  });

  it('busca o JWKS do nosso user pool uma vez só', async () => {
    const jwks = createJwksFalso();
    const verificar = createVerificadorFalso(jwks);
    await verificar(`Bearer ${createToken()}`);
    await verificar(`Bearer ${createToken()}`);
    expect(jwks.pedidos).toEqual([`${EMISSOR}/.well-known/jwks.json`]);
  });

  it.each(AUTORIZACOES_RECUSADAS)('recusa autorização %s', async (_caso, build) => {
    const resultado = await createVerificadorFalso()(build());
    expect(resultado.ok).toBe(false);
    expect(!resultado.ok && resultado.motivo).not.toBe('chaves_indisponiveis');
  });

  it('distingue ausente, vencido e recusado', async () => {
    const verificar = createVerificadorFalso();
    const vencido = createToken({ conteudo: { exp: 1_700_000_000 } });
    expect(await verificar(undefined)).toEqual({ ok: false, motivo: 'ausente' });
    expect(await verificar(`Bearer ${vencido}`)).toEqual({ ok: false, motivo: 'vencido' });
    expect(await verificar('Bearer x')).toEqual({ ok: false, motivo: 'recusado' });
  });

  it('continua recusando a chave desconhecida durante a espera do JWKS', async () => {
    const jwks = createJwksFalso();
    const verificar = createVerificadorFalso(jwks);
    const desconhecida = `Bearer ${createToken({ cabecalho: { kid: 'outra' } })}`;
    expect(await verificar(desconhecida)).toEqual({ ok: false, motivo: 'recusado' });
    expect(await verificar(desconhecida)).toEqual({ ok: false, motivo: 'recusado' });
    expect(await verificar(`Bearer ${createToken()}`)).toMatchObject({ ok: true });
    expect(jwks.pedidos).toHaveLength(1);
  });

  it.each<[string, () => unknown]>([
    [
      'falha de rede',
      () => {
        throw new FetchError('https://exemplo', 'sem rede');
      },
    ],
    [
      'erro fora da biblioteca',
      () => {
        throw new Error('inesperado');
      },
    ],
    ['resposta sem chaves', () => ({ erro: 'x' })],
    ['chave malformada', () => ({ keys: [{}] })],
  ])('separa %s de token recusado', async (_caso, responder) => {
    const verificar = createVerificadorFalso(createJwksFalso(responder));
    expect(await verificar(`Bearer ${createToken()}`)).toEqual({
      ok: false,
      motivo: 'chaves_indisponiveis',
    });
  });
});
