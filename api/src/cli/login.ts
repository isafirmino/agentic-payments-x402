import type { ConfigDaCli } from './config.js';
import { exchangeCodigo } from './exchange-codigo.js';
import { openRetorno } from './open-retorno.js';
import { createSegredos } from './pkce.js';
import type { GerarAleatorio, Segredos } from './pkce.js';
import type { EnviarPedido } from './send-pedido.js';

export interface DependenciasDoLogin {
  enviar: EnviarPedido;
  gerarAleatorio: GerarAleatorio;
  escrever: (texto: string) => void;
  portaDoRetorno?: number;
  prazoDoLoginMs?: number;
}

export type MotivoDoLogin =
  'porta_ocupada' | 'falha' | 'recusado' | 'prazo' | 'sem_resposta' | 'recusada' | 'invalida';

export type ResultadoDoLogin = { ok: true; token: string } | { ok: false; motivo: MotivoDoLogin };

export const MENSAGENS_DO_LOGIN: Record<MotivoDoLogin, string> = {
  porta_ocupada:
    'A porta 8976, usada para receber o login, está ocupada. Feche o outro programa que a usa e rode o comando de novo.',
  falha: 'Não foi possível abrir o endereço local que recebe o login.',
  recusado: 'O Cognito não concluiu o login. Rode o comando de novo para tentar outra vez.',
  prazo: 'O login não foi concluído em 5 minutos. Rode o comando de novo.',
  sem_resposta:
    'Não foi possível falar com o Cognito para concluir o login. Confira a conexão e COGNITO_URL_DE_LOGIN e rode o comando de novo.',
  recusada:
    'O Cognito recusou a conclusão do login. Confira COGNITO_URL_DE_LOGIN e COGNITO_CLIENT_ID e rode o comando de novo.',
  invalida: 'O Cognito respondeu ao login fora do formato esperado.',
};

function buildUrlDeEntrada(
  { urlDeLogin, clientId }: ConfigDaCli,
  { desafio, state }: Segredos,
  endereco: string,
): string {
  const url = new URL('/oauth2/authorize', urlDeLogin);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: endereco,
    scope: 'openid',
    state,
    code_challenge: desafio,
    code_challenge_method: 'S256',
  }).toString();
  return url.href;
}

export async function loginUsuario(
  config: ConfigDaCli,
  dependencias: DependenciasDoLogin,
): Promise<ResultadoDoLogin> {
  const { enviar, gerarAleatorio, escrever, portaDoRetorno, prazoDoLoginMs } = dependencias;
  const segredos = createSegredos(gerarAleatorio);
  const abertura = await openRetorno({
    state: segredos.state,
    ...(portaDoRetorno === undefined ? {} : { porta: portaDoRetorno }),
    ...(prazoDoLoginMs === undefined ? {} : { prazoMs: prazoDoLoginMs }),
  });
  if (!abertura.ok) {
    return abertura;
  }
  const { endereco, esperar } = abertura.retorno;
  escrever('Para entrar, abra este endereço no navegador desta máquina, em até 5 minutos:');
  escrever(buildUrlDeEntrada(config, segredos, endereco));
  const resultado = await esperar();
  if (!resultado.ok) {
    return resultado;
  }
  return exchangeCodigo(enviar, {
    urlDeLogin: config.urlDeLogin,
    clientId: config.clientId,
    codigo: resultado.codigo,
    verificador: segredos.verificador,
    endereco,
  });
}
