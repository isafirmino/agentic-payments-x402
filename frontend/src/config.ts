export interface ConfigDoFrontend {
  readonly apiUrl: string;
  readonly urlDeLogin: string;
  readonly clientId: string;
}

export type ResultadoDaConfig =
  { ok: true; config: ConfigDoFrontend } | { ok: false; erro: string };

const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1']);
const CLIENT_ID_VALIDO = /^[a-zA-Z0-9_-]{8,128}$/;

function readTextoObrigatorio(
  ambiente: Readonly<Record<string, string | undefined>>,
  chave: string,
): string | null {
  const bruto = ambiente[chave]?.trim();
  return bruto === undefined || bruto.length === 0 ? null : bruto;
}

function parseUrlBase(bruto: string, exigirHttps: boolean): string | null {
  let url: URL;
  try {
    url = new URL(bruto);
  } catch {
    return null;
  }
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return null;
  }
  if (exigirHttps) {
    if (url.protocol !== 'https:') {
      return null;
    }
  } else {
    const localHttp = url.protocol === 'http:' && HOSTS_LOCAIS.has(url.hostname);
    if (url.protocol !== 'https:' && !localHttp) {
      return null;
    }
  }
  return url.href.replace(/\/+$/, '');
}

export function readConfig(
  ambiente: Readonly<Record<string, string | undefined>>,
): ResultadoDaConfig {
  const apiBruta = readTextoObrigatorio(ambiente, 'VITE_API_URL');
  const loginBruto = readTextoObrigatorio(ambiente, 'VITE_COGNITO_URL_DE_LOGIN');
  const clientId = readTextoObrigatorio(ambiente, 'VITE_COGNITO_CLIENT_ID');

  if (apiBruta === null || loginBruto === null || clientId === null) {
    return {
      ok: false,
      erro: 'Configuração incompleta: defina VITE_API_URL, VITE_COGNITO_URL_DE_LOGIN e VITE_COGNITO_CLIENT_ID.',
    };
  }

  const apiUrl = parseUrlBase(apiBruta, false);
  if (apiUrl === null) {
    return {
      ok: false,
      erro: 'VITE_API_URL inválida: informe um endereço http://localhost, http://127.0.0.1 ou https:// sem query nem credenciais.',
    };
  }

  const urlDeLogin = parseUrlBase(loginBruto, true);
  if (urlDeLogin === null) {
    return {
      ok: false,
      erro: 'VITE_COGNITO_URL_DE_LOGIN inválida: informe um endereço https:// do Cognito sem query nem credenciais.',
    };
  }

  if (!CLIENT_ID_VALIDO.test(clientId)) {
    return {
      ok: false,
      erro: 'VITE_COGNITO_CLIENT_ID inválido.',
    };
  }

  return { ok: true, config: { apiUrl, urlDeLogin, clientId } };
}
