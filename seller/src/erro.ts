import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export function respondErro(
  c: Context,
  status: ContentfulStatusCode,
  codigo: string,
  mensagem: string,
): Response {
  return c.json({ erro: { codigo, mensagem } }, status);
}
