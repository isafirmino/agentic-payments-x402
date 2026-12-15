import { useEffect, useRef, useState } from 'react';
import { createClienteDaApi } from './api/cliente.js';
import type { Resumo } from './api/cliente.js';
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
import { CartaoViagem } from './componentes/CartaoViagem.js';
import { Chat } from './componentes/Chat.js';
import type { MensagemDoChat } from './componentes/Chat.js';
import { OpcoesAvancadas } from './componentes/OpcoesAvancadas.js';
import { PainelOrcamento } from './componentes/PainelOrcamento.js';
import { TelaEntrada } from './componentes/TelaEntrada.js';
import { readConfig } from './config.js';
import type { ResultadoDaConfig } from './config.js';
import { TETO_PADRAO_TEXTO, parseTeto } from './dominio/teto.js';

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
  readonly agora?: Date;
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
  agora,
}: DependenciasDoApp) {
  const emRetorno = localizacao.pathname === '/entrar';
  const [token, setToken] = useState<string | null>(null);
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  const [processandoLogin, setProcessandoLogin] = useState(emRetorno && config.ok);
  const [erroLogin, setErroLogin] = useState<string | null>(config.ok ? null : config.erro);

  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [tetoTexto, setTetoTexto] = useState(TETO_PADRAO_TEXTO);
  const [mensagens, setMensagens] = useState<readonly MensagemDoChat[]>([]);
  const [pergunta, setPergunta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erroChat, setErroChat] = useState<string | null>(null);
  const [atualizandoResumo, setAtualizandoResumo] = useState(false);
  const [erroResumo, setErroResumo] = useState<string | null>(null);

  const promessaDeRetorno = useRef<Promise<ResultadoDoLogin> | null>(null);
  const contadorDeMensagens = useRef(0);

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
        setSessaoExpirada(false);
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

  function nextIdMensagem(): string {
    contadorDeMensagens.current += 1;
    return `msg-${String(contadorDeMensagens.current)}`;
  }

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
    setSessaoExpirada(false);
    setResumo(null);
    setTetoTexto(TETO_PADRAO_TEXTO);
    setMensagens([]);
    setPergunta('');
    setErroChat(null);
    setErroResumo(null);
    if (!config.ok) {
      return;
    }
    const urlDeSaida = buildUrlDeSaidaPadrao(localizacao.origin);
    redirecionar(buildUrlDeSaida(config.config, urlDeSaida));
  }

  function handleSessaoExpirada(): void {
    setToken(null);
    setSessaoExpirada(true);
    setErroChat(null);
  }

  function resetConversa(): void {
    if (enviando) {
      return;
    }
    setResumo(null);
    setTetoTexto(TETO_PADRAO_TEXTO);
    setMensagens([]);
    setPergunta('');
    setErroChat(null);
    setErroResumo(null);
  }

  async function refreshResumo(): Promise<void> {
    if (resumo === null || atualizandoResumo || enviando || token === null || !config.ok) {
      return;
    }
    setAtualizandoResumo(true);
    setErroResumo(null);
    const cliente = createClienteDaApi(enviar, config.config.apiUrl, token);
    const resultado = await cliente.getResumo(resumo.tarefaId);
    if (resultado.ok) {
      setResumo(resultado.resumo);
    } else if (resultado.motivo === 'nao_autenticado') {
      handleSessaoExpirada();
    } else {
      setErroResumo(resultado.mensagem);
    }
    setAtualizandoResumo(false);
  }

  async function sendPergunta(): Promise<void> {
    const texto = pergunta.trim();
    if (texto.length === 0 || enviando || token === null || !config.ok) {
      return;
    }

    let tarefaAtual = resumo?.tarefaId ?? null;
    if (tarefaAtual === null) {
      const validacao = parseTeto(tetoTexto);
      if (!validacao.ok) {
        setErroChat(validacao.erro);
        return;
      }
    }

    setEnviando(true);
    setErroChat(null);

    const cliente = createClienteDaApi(enviar, config.config.apiUrl, token);

    if (tarefaAtual === null) {
      const criada = await cliente.createTarefa(tetoTexto.trim());
      if (!criada.ok) {
        setEnviando(false);
        if (criada.motivo === 'nao_autenticado') {
          handleSessaoExpirada();
        } else {
          setErroChat(criada.mensagem);
        }
        return;
      }
      tarefaAtual = criada.resumo.tarefaId;
      setResumo(criada.resumo);
    }

    setMensagens((anteriores) => [...anteriores, { id: nextIdMensagem(), autor: 'voce', texto }]);
    setPergunta('');

    const resultado = await cliente.sendMensagem(tarefaAtual, texto);
    if (resultado.ok) {
      setMensagens((anteriores) => [
        ...anteriores,
        { id: nextIdMensagem(), autor: 'agente', texto: resultado.resposta.resposta },
      ]);
      if (resultado.resposta.resumo !== null) {
        setResumo(resultado.resposta.resumo);
      }
      setEnviando(false);
      return;
    }

    if (resultado.motivo === 'nao_autenticado') {
      handleSessaoExpirada();
      setEnviando(false);
      return;
    }

    if (resultado.motivo === 'agente') {
      setErroChat(resultado.mensagem);
      if (resultado.resumo !== null) {
        setResumo(resultado.resumo);
      } else {
        const atualizado = await cliente.getResumo(tarefaAtual);
        if (atualizado.ok) {
          setResumo(atualizado.resumo);
        } else if (atualizado.motivo === 'nao_autenticado') {
          handleSessaoExpirada();
        }
      }
      setEnviando(false);
      return;
    }

    setErroChat(resultado.mensagem);
    if (resultado.motivo === 'incerto') {
      const atualizado = await cliente.getResumo(tarefaAtual);
      if (atualizado.ok) {
        setResumo(atualizado.resumo);
      } else if (atualizado.motivo === 'nao_autenticado') {
        handleSessaoExpirada();
      }
    }
    setEnviando(false);
  }

  if (token === null && !sessaoExpirada) {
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
        <CartaoViagem {...(agora === undefined ? {} : { agora })} />
        <div className="area-trabalho">
          <Chat
            mensagens={mensagens}
            pergunta={pergunta}
            enviando={enviando}
            erro={erroChat}
            sessaoExpirada={sessaoExpirada}
            podeIniciarNovaConversa={resumo !== null || mensagens.length > 0}
            opcoesAvancadas={
              <OpcoesAvancadas
                tetoTexto={tetoTexto}
                tetoTravado={resumo === null ? null : resumo.teto}
                desabilitado={enviando || sessaoExpirada}
                onTetoChange={setTetoTexto}
              />
            }
            onPerguntaChange={setPergunta}
            onEnviar={() => {
              void sendPergunta();
            }}
            onNovaConversa={resetConversa}
            onEntrarNovamente={() => {
              void startEntrada();
            }}
          />
          <PainelOrcamento
            resumo={resumo}
            tetoTexto={tetoTexto}
            atualizando={atualizandoResumo}
            erroAtualizacao={erroResumo}
            desabilitado={enviando || sessaoExpirada}
            onAtualizar={() => {
              void refreshResumo();
            }}
          />
        </div>
      </main>
    </div>
  );
}
