import { useEffect, useRef, useState } from 'react';
import {
  buildUrlDeEntrada,
  buildUrlDeRetorno,
  buildUrlDeSaida,
  buildUrlDeSaidaPadrao,
  processRetorno,
} from './autenticacao/cognito.js';
import type { FetchHttp, ResultadoDoLogin } from './autenticacao/cognito.js';
import { createSegredos, saveEstadoPendente } from './autenticacao/pkce.js';
import type { ArmazenamentoDeSessao, GerarBytes } from './autenticacao/pkce.js';
import { TelaEntrada } from './componentes/TelaEntrada.js';
import { readConfig } from './config.js';
import type { ResultadoDaConfig } from './config.js';

export interface DependenciasDoApp {
  readonly config?: ResultadoDaConfig;
  readonly enviar?: FetchHttp;
  readonly armazenamento?: ArmazenamentoDeSessao;
  readonly gerarBytes?: GerarBytes;
  readonly redirecionar?: (url: string) => void;
  readonly limparEndereco?: () => void;
  readonly localizacao?: {
    readonly origin: string;
    readonly pathname: string;
    readonly search: string;
  };
}

function defaultRedirecionar(url: string): void {
  window.location.assign(url);
}

function defaultLimparEndereco(): void {
  window.history.replaceState(null, '', '/');
}

function readConfigPadrao(): ResultadoDaConfig {
  return readConfig({
    VITE_API_URL: import.meta.env.VITE_API_URL as string | undefined,
    VITE_COGNITO_URL_DE_LOGIN: import.meta.env.VITE_COGNITO_URL_DE_LOGIN as string | undefined,
    VITE_COGNITO_CLIENT_ID: import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined,
  });
}

export function App({
  config = readConfigPadrao(),
  enviar = (entrada, opcoes) => fetch(entrada, opcoes),
  armazenamento = window.sessionStorage,
  gerarBytes,
  redirecionar = defaultRedirecionar,
  limparEndereco = defaultLimparEndereco,
  localizacao = window.location,
}: DependenciasDoApp) {
  const emRetorno = localizacao.pathname === '/entrar';
  const [token, setToken] = useState<string | null>(null);
  const [processandoLogin, setProcessandoLogin] = useState(emRetorno && config.ok);
  const [erroLogin, setErroLogin] = useState<string | null>(config.ok ? null : config.erro);
  const promessaDeRetorno = useRef<Promise<ResultadoDoLogin> | null>(null);

  useEffect(() => {
    if (!emRetorno || !config.ok) {
      return;
    }
    let ativo = true;
    if (promessaDeRetorno.current === null) {
      const parametros = new URLSearchParams(localizacao.search);
      limparEndereco();
      const urlDeRetorno = buildUrlDeRetorno(localizacao.origin);
      promessaDeRetorno.current = processRetorno(
        parametros,
        armazenamento,
        enviar,
        config.config,
        urlDeRetorno,
      );
    }

    void promessaDeRetorno.current.then((resultado) => {
      if (!ativo) {
        return;
      }
      if (resultado.ok) {
        setToken(resultado.token);
        setErroLogin(null);
      } else {
        setErroLogin(resultado.mensagem);
      }
      setProcessandoLogin(false);
    });

    return () => {
      ativo = false;
    };
  }, [
    armazenamento,
    config,
    emRetorno,
    enviar,
    limparEndereco,
    localizacao.origin,
    localizacao.search,
  ]);

  async function startEntrada(): Promise<void> {
    if (!config.ok) {
      setErroLogin(config.erro);
      return;
    }
    setProcessandoLogin(true);
    setErroLogin(null);
    const segredos = await createSegredos(gerarBytes);
    saveEstadoPendente(armazenamento, {
      verificador: segredos.verificador,
      state: segredos.state,
    });
    const urlDeRetorno = buildUrlDeRetorno(localizacao.origin);
    redirecionar(buildUrlDeEntrada(config.config, segredos, urlDeRetorno));
  }

  function finishSessao(): void {
    setToken(null);
    if (!config.ok) {
      return;
    }
    const urlDeSaida = buildUrlDeSaidaPadrao(localizacao.origin);
    redirecionar(buildUrlDeSaida(config.config, urlDeSaida));
  }

  if (token === null) {
    return (
      <TelaEntrada
        processando={processandoLogin}
        erro={erroLogin}
        desabilitado={!config.ok}
        onEntrar={() => {
          void startEntrada();
        }}
      />
    );
  }

  return (
    <div className="pagina-aplicacao">
      <header className="barra-topo">
        <div className="marca">
          <span className="marca-emblema" aria-hidden="true">
            A
          </span>
          <div>
            <p className="marca-nome">Astra Companhia Aérea</p>
            <p className="marca-slogan">Da chegada ao último passeio.</p>
          </div>
        </div>
        <div className="acoes-topo">
          <span className="selo-ambiente">Viagem e atrações fictícias · Base Sepolia</span>
          <button type="button" className="botao-secundario" onClick={finishSessao}>
            Sair
          </button>
        </div>
      </header>

      <main className="conteudo-principal">
        <section className="cartao-painel">
          <p className="etiqueta-secao">Minhas Viagens</p>
          <h1>Sessão autenticada</h1>
          <p>Você entrou com sucesso na área Minhas Viagens da Astra Companhia Aérea.</p>
        </section>
      </main>
    </div>
  );
}
