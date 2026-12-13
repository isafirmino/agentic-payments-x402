import type { MiddlewareHandler } from 'hono';
import { HTTPFacilitatorClient } from '@x402/core/server';
import type { FacilitatorClient, RouteConfig, RoutesConfig } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { bazaarResourceServerExtension, declareDiscoveryExtension } from '@x402/extensions/bazaar';
import { paymentMiddleware, x402ResourceServer } from '@x402/hono';
import type { Config } from './config.js';
import { respondErro } from './erro.js';
import type { EscreverLog } from './log.js';
import { ATIVO, OFERTAS, REDE } from './ofertas.js';
import type { Oferta } from './ofertas.js';
import { toJsonSchema } from './parametros.js';

export const ESQUEMA_DE_PAGAMENTO = 'exact';
export const TIMEOUT_DO_FACILITADOR_MS = 15_000;
export const PRAZO_DO_PAGAMENTO_SEGUNDOS = 300;
const LIMITE_DO_DETALHE = 200;

function buildRota(oferta: Oferta, payTo: Config['payTo']): RouteConfig {
  return {
    accepts: {
      scheme: ESQUEMA_DE_PAGAMENTO,
      network: REDE,
      payTo,
      maxTimeoutSeconds: PRAZO_DO_PAGAMENTO_SEGUNDOS,
      price: {
        amount: String(oferta.precoUnidades),
        asset: ATIVO.endereco,
        extra: { name: ATIVO.nomeEip712, version: ATIVO.versaoEip712 },
      },
    },
    description: oferta.descricao,
    mimeType: 'application/json',
    extensions: declareDiscoveryExtension({
      input: oferta.exemploDeEntrada,
      inputSchema: toJsonSchema(oferta.parametros),
    }),
  };
}

export function buildRotasPagas(payTo: Config['payTo']): RoutesConfig {
  return Object.fromEntries(
    Object.values(OFERTAS).map((oferta) => [
      `${oferta.metodo} ${oferta.rota}`,
      buildRota(oferta, payTo),
    ]),
  );
}

export function createFacilitador(config: Config): FacilitatorClient {
  return new HTTPFacilitatorClient({
    url: config.facilitatorUrl,
    timeoutMs: TIMEOUT_DO_FACILITADOR_MS,
  });
}

export function buildPagamento(
  config: Config,
  facilitador: FacilitatorClient,
  escreverLog: EscreverLog,
): MiddlewareHandler {
  const servidor = new x402ResourceServer(facilitador).register(REDE, new ExactEvmScheme());
  servidor.registerExtension(bazaarResourceServerExtension);
  const middleware = paymentMiddleware(buildRotasPagas(config.payTo), servidor);
  return async (c, next) => {
    const estado = { chamouRota: false };
    const resposta = await middleware(c, async () => {
      estado.chamouRota = true;
      await next();
    });
    const final = resposta ?? c.res;
    if (estado.chamouRota || final.status < 500) {
      return resposta;
    }
    const detalhe = (await final.clone().text()).slice(0, LIMITE_DO_DETALHE);
    escreverLog(
      JSON.stringify({ rota: c.req.path, falha: 'facilitador', status: final.status, detalhe }),
    );
    return respondErro(
      c,
      503,
      'facilitador_indisponivel',
      'O facilitador de pagamentos está indisponível. Nada foi cobrado; tente de novo.',
    );
  };
}
