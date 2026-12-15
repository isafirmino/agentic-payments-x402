import { useEffect, useRef, useState } from 'react';
import { createClienteDaApi } from './api/cliente.js';
import type { ClienteDaApi, ProgressoDaResposta, Resumo } from './api/cliente.js';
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
import { ChamadaDoAgente } from './componentes/ChamadaDoAgente.js';
import { Chat } from './componentes/Chat.js';
import type { MensagemDoChat } from './componentes/Chat.js';
import { EtapasDoAgente } from './componentes/EtapasDoAgente.js';
import { Marca } from './componentes/Marca.js';
import { OpcoesAvancadas } from './componentes/OpcoesAvancadas.js';
import { Paisagem } from './componentes/Paisagem.js';
import { PainelOrcamento } from './componentes/PainelOrcamento.js';
import { TelaEntrada } from './componentes/TelaEntrada.js';
import { readConfig } from './config.js';
import type { ResultadoDaConfig } from './config.js';
import { closeEtapas } from './dominio/etapa.js';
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

const CONFIG_PADRAO: ResultadoDaConfig = readConfig({
  VITE_API_URL: import.meta.env.VITE_API_URL as string | undefined,
  VITE_COGNITO_URL_DE_LOGIN: import.meta.env.VITE_COGNITO_URL_DE_LOGIN as string | undefined,
  VITE_COGNITO_CLIENT_ID: import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined,
});

function sendFetchPadrao(entrada: string, opcoes: RequestInit): Promise<Response> {
  return fetch(entrada, opcoes);
}

const AVISO_EM_ANDAMENTO =
  'O assistente pode ainda estar terminando a consulta. Espere alguns instantes antes de pedir de novo.';

const AVISO_DE_COMPRA = 'Confira no resumo se houve compra.';
const ERRO_SEM_TEXTO = 'Não consegui escrever a resposta. Pergunte de novo, por favor.';

function cleanMensagem(mensagem: string): string {
  return mensagem.replace(AVISO_DE_COMPRA, '').trim();
}

function redirectPadrao(url: string): void {
  window.location.assign(url);
}

function clearEnderecoPadrao(): void {
  window.history.replaceState(null, '', '/');
}

export function App({
  config = CONFIG_PADRAO,
  enviar = sendFetchPadrao,
  armazenamento = window.sessionStorage,
  gerarBytes,
  redirecionar = redirectPadrao,
  limparEndereco = clearEnderecoPadrao,
  localizacao = window.location,
  agora,
}: DependenciasDoApp) {
  const retornoInicial = useRef({
    emRetorno: localizacao.pathname === '/entrar',
    origin: localizacao.origin,
    search: localizacao.search,
  });

  const [token, setToken] = useState<string | null>(null);
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  const [processandoLogin, setProcessandoLogin] = useState(
    retornoInicial.current.emRetorno && config.ok,
  );
  const [erroLogin, setErroLogin] = useState<string | null>(config.ok ? null : config.erro);

  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [tetoTexto, setTetoTexto] = useState(TETO_PADRAO_TEXTO);
  const [mensagens, setMensagens] = useState<readonly MensagemDoChat[]>([]);
  const [pergunta, setPergunta] = useState('');
  const [chatAberto, setChatAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroChat, setErroChat] = useState<string | null>(null);
  const [atualizandoResumo, setAtualizandoResumo] = useState(false);
  const [erroResumo, setErroResumo] = useState<string | null>(null);

  const promessaDeRetorno = useRef<Promise<ResultadoDoLogin> | null>(null);
  const contadorDeMensagens = useRef(0);
  const geracaoDaConversa = useRef(0);
  const enviandoRef = useRef(false);
  const entrandoRef = useRef(false);
  const atualizandoRef = useRef(false);

  useEffect(() => {
    const { emRetorno, origin, search } = retornoInicial.current;
    if (!emRetorno || !config.ok) {
      return;
    }
    let ativo = true;
    if (promessaDeRetorno.current === null) {
      const parametros = new URLSearchParams(search);
      limparEndereco();
      const urlDeRetorno = buildUrlDeRetorno(origin);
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
  }, [armazenamento, config, enviar, limparEndereco]);

  function nextIdMensagem(): string {
    contadorDeMensagens.current += 1;
    return `msg-${String(contadorDeMensagens.current)}`;
  }

  async function startEntrada(): Promise<void> {
    if (!config.ok || entrandoRef.current) {
      if (!config.ok) {
        setErroLogin(config.erro);
      }
      return;
    }
    entrandoRef.current = true;
    setProcessandoLogin(true);
    setErroLogin(null);
    try {
      const segredos = await createSegredos(gerarBytes);
      saveEstadoPendente(armazenamento, {
        verificador: segredos.verificador,
        state: segredos.state,
      });
      const urlDeRetorno = buildUrlDeRetorno(retornoInicial.current.origin);
      redirecionar(buildUrlDeEntrada(config.config, segredos, urlDeRetorno));
    } catch {
      entrandoRef.current = false;
      setProcessandoLogin(false);
      setErroLogin(
        'Não foi possível iniciar o login neste navegador. Verifique se o armazenamento de sessão está habilitado.',
      );
    }
  }

  function finishSessao(): void {
    geracaoDaConversa.current += 1;
    setToken(null);
    setSessaoExpirada(false);
    setChatAberto(false);
    setResumo(null);
    setTetoTexto(TETO_PADRAO_TEXTO);
    setMensagens([]);
    setPergunta('');
    setErroChat(null);
    setErroResumo(null);
    if (!config.ok) {
      return;
    }
    const urlDeSaida = buildUrlDeSaidaPadrao(retornoInicial.current.origin);
    redirecionar(buildUrlDeSaida(config.config, urlDeSaida));
  }

  function handleSessaoExpirada(): void {
    setToken(null);
    setSessaoExpirada(true);
    setErroChat(null);
  }

  function resetConversa(): void {
    if (enviandoRef.current) {
      return;
    }
    geracaoDaConversa.current += 1;
    setResumo(null);
    setTetoTexto(TETO_PADRAO_TEXTO);
    setMensagens([]);
    setPergunta('');
    setErroChat(null);
    setErroResumo(null);
  }

  function saveMensagem(mensagem: MensagemDoChat): void {
    setMensagens((anteriores) =>
      anteriores.some(({ id }) => id === mensagem.id)
        ? anteriores.map((anterior) => (anterior.id === mensagem.id ? mensagem : anterior))
        : [...anteriores, mensagem],
    );
  }

  async function syncResumo(
    cliente: ClienteDaApi,
    tarefaId: string,
    geracaoEsperada: number,
  ): Promise<void> {
    const atualizado = await cliente.getResumo(tarefaId);
    if (geracaoDaConversa.current !== geracaoEsperada) {
      return;
    }
    if (atualizado.ok) {
      setResumo(atualizado.resumo);
      setErroResumo(null);
    } else if (atualizado.motivo === 'nao_autenticado') {
      handleSessaoExpirada();
    } else {
      setErroResumo(atualizado.mensagem);
    }
  }

  async function refreshResumo(): Promise<void> {
    if (
      resumo === null ||
      atualizandoRef.current ||
      enviandoRef.current ||
      token === null ||
      !config.ok
    ) {
      return;
    }
    atualizandoRef.current = true;
    setAtualizandoResumo(true);
    setErroResumo(null);
    const geracao = geracaoDaConversa.current;
    try {
      const cliente = createClienteDaApi(enviar, config.config.apiUrl, token);
      await syncResumo(cliente, resumo.tarefaId, geracao);
    } finally {
      atualizandoRef.current = false;
      setAtualizandoResumo(false);
    }
  }

  async function sendPergunta(): Promise<void> {
    const texto = pergunta.trim();
    if (texto.length === 0 || enviandoRef.current || token === null || !config.ok) {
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

    enviandoRef.current = true;
    setEnviando(true);
    setErroChat(null);
    geracaoDaConversa.current += 1;
    const geracao = geracaoDaConversa.current;

    try {
      const cliente = createClienteDaApi(enviar, config.config.apiUrl, token);

      if (tarefaAtual === null) {
        const criada = await cliente.createTarefa(tetoTexto.trim());
        if (geracaoDaConversa.current !== geracao) {
          return;
        }
        if (!criada.ok) {
          if (criada.motivo === 'nao_autenticado') {
            handleSessaoExpirada();
          } else {
            setErroChat(criada.mensagem);
          }
          return;
        }
        tarefaAtual = criada.resumo.tarefaId;
        setResumo(criada.resumo);
        setErroResumo(null);
      }

      setMensagens((anteriores) => [...anteriores, { id: nextIdMensagem(), autor: 'voce', texto }]);
      setPergunta('');

      const idDaResposta = nextIdMensagem();
      let progresso: ProgressoDaResposta = { texto: '', etapas: [] };
      const resultado = await cliente.sendMensagem(tarefaAtual, texto, (recebido) => {
        if (geracaoDaConversa.current === geracao) {
          progresso = recebido;
          saveMensagem({ id: idDaResposta, autor: 'agente', ...recebido });
        }
      });
      if (geracaoDaConversa.current !== geracao) {
        return;
      }
      const etapas = closeEtapas(progresso.etapas);
      if (!resultado.ok && (progresso.texto !== '' || etapas.length > 0)) {
        saveMensagem({
          id: idDaResposta,
          autor: 'agente',
          texto: progresso.texto,
          etapas,
          interrompida: true,
        });
      }
      if (resultado.ok) {
        const { resposta, resumo: resumoFinal } = resultado.resposta;
        saveMensagem({
          id: idDaResposta,
          autor: 'agente',
          texto: resposta,
          etapas,
        });
        if (resposta === '') {
          setErroChat(ERRO_SEM_TEXTO);
        }
        if (resumoFinal !== null) {
          setResumo(resumoFinal);
          setErroResumo(null);
        } else {
          await syncResumo(cliente, tarefaAtual, geracao);
        }
        return;
      }

      if (resultado.motivo === 'nao_autenticado') {
        handleSessaoExpirada();
        return;
      }

      if (resultado.motivo === 'agente') {
        const semResumo = resultado.resumo === null && resultado.emAndamento;
        setErroChat(
          semResumo
            ? `${cleanMensagem(resultado.mensagem)} ${AVISO_EM_ANDAMENTO}`
            : cleanMensagem(resultado.mensagem),
        );
        if (resultado.resumo !== null) {
          setResumo(resultado.resumo);
          setErroResumo(resultado.emAndamento ? AVISO_EM_ANDAMENTO : null);
        } else {
          await syncResumo(cliente, tarefaAtual, geracao);
        }
        return;
      }

      const incerto = resultado.motivo === 'incerto';
      setErroChat(
        incerto
          ? `${cleanMensagem(resultado.mensagem)} ${AVISO_EM_ANDAMENTO}`
          : cleanMensagem(resultado.mensagem),
      );
      if (incerto) {
        await syncResumo(cliente, tarefaAtual, geracao);
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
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
      <div className="capa">
        <Paisagem />
        <header className="barra-topo">
          <Marca />
          <div className="acoes-topo">
            <span className="selo-ambiente">Minhas Viagens</span>
            <button type="button" className="botao-secundario" onClick={finishSessao}>
              Sair
            </button>
          </div>
        </header>
        <div className="capa-texto">
          <h1>Boa estadia em Florianópolis!</h1>
          <p>Sua viagem já começou. Falta só escolher os passeios.</p>
        </div>
      </div>

      <main className="conteudo-principal">
        <CartaoViagem {...(agora === undefined ? {} : { agora })} />
        {chatAberto ? (
          <div className="area-trabalho">
            <Chat
              mensagens={mensagens}
              pergunta={pergunta}
              enviando={enviando}
              erro={erroChat}
              sessaoExpirada={sessaoExpirada}
              processandoLogin={processandoLogin}
              podeIniciarNovaConversa={resumo !== null || mensagens.length > 0}
              onPerguntaChange={setPergunta}
              onEnviar={() => {
                void sendPergunta();
              }}
              onNovaConversa={resetConversa}
              onEntrarNovamente={() => {
                void startEntrada();
              }}
            />
            <OpcoesAvancadas
              tetoTexto={tetoTexto}
              tetoTravado={resumo === null ? null : resumo.teto}
              desabilitado={enviando || sessaoExpirada}
              onTetoChange={setTetoTexto}
            >
              <PainelOrcamento
                resumo={resumo}
                tetoTexto={tetoTexto}
                atualizando={atualizandoResumo}
                erroAtualizacao={erroResumo}
                respondendo={enviando}
                desabilitado={enviando || sessaoExpirada}
                onAtualizar={() => {
                  void refreshResumo();
                }}
              />
              <EtapasDoAgente
                etapas={mensagens
                  .flatMap(({ etapas }) => etapas ?? [])
                  .map((etapa, indice) => ({ ...etapa, id: indice + 1 }))}
                compras={resumo?.compras ?? []}
              />
            </OpcoesAvancadas>
          </div>
        ) : (
          <ChamadaDoAgente
            onAbrir={(texto = '') => {
              setPergunta(texto);
              setChatAberto(true);
            }}
          />
        )}
      </main>

      <footer className="rodape">
        Astra é uma companhia aérea fictícia, criada para demonstração. Viagem, horários e atrações
        são simulados, e os pagamentos usam USDC de teste na Base Sepolia.
      </footer>
    </div>
  );
}
