import { useRef, useState } from 'react';
import { createClienteDaApi } from './api/cliente.js';
import type { ClienteDaApi, ProgressoDaResposta, Resumo } from './api/cliente.js';
import type { FetchHttp } from './autenticacao/cognito.js';
import { BuscaDeViagem } from './componentes/BuscaDeViagem.js';
import { CartaoDaOferta } from './componentes/CartaoDaOferta.js';
import { CartaoDeAcesso } from './componentes/CartaoDeAcesso.js';
import { CartaoViagem } from './componentes/CartaoViagem.js';
import { Chat } from './componentes/Chat.js';
import type { MensagemDoChat } from './componentes/Chat.js';
import { EtapasDoAgente } from './componentes/EtapasDoAgente.js';
import { Marca } from './componentes/Marca.js';
import { MeusPasseios } from './componentes/MeusPasseios.js';
import { OpcoesAvancadas } from './componentes/OpcoesAvancadas.js';
import { Paisagem } from './componentes/Paisagem.js';
import { PainelOrcamento } from './componentes/PainelOrcamento.js';
import { Vitrine } from './componentes/Vitrine.js';
import { readConfig } from './config.js';
import type { ResultadoDaConfig } from './config.js';
import { closeEtapas } from './dominio/etapa.js';
import { formatReais } from './dominio/reais.js';
import { TETO_PADRAO_TEXTO, parseTeto } from './dominio/teto.js';
import { usePassageiro } from './usePassageiro.js';

export interface DependenciasDoApp {
  readonly config?: ResultadoDaConfig;
  readonly enviar?: FetchHttp;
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

export function App({
  config = CONFIG_PADRAO,
  enviar = sendFetchPadrao,
  agora,
}: DependenciasDoApp) {
  const [aberturaDaPagina] = useState(() => agora ?? new Date());
  const [token, setToken] = useState<string | null>(null);
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  const [acessoVirado, setAcessoVirado] = useState(false);

  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [tetoTexto, setTetoTexto] = useState(TETO_PADRAO_TEXTO);
  const [mensagens, setMensagens] = useState<readonly MensagemDoChat[]>([]);
  const [pergunta, setPergunta] = useState('');
  const [chatAberto, setChatAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroChat, setErroChat] = useState<string | null>(null);
  const [atualizandoResumo, setAtualizandoResumo] = useState(false);
  const [erroResumo, setErroResumo] = useState<string | null>(null);

  const contadorDeMensagens = useRef(0);
  const geracaoDaConversa = useRef(0);
  const enviandoRef = useRef(false);
  const atualizandoRef = useRef(false);

  const {
    passageiro,
    erro: erroDoPassageiro,
    erroDaOferta,
    emAndamento,
    loadPassageiro,
    reservePasseio,
    cancelReserva,
    clearPassageiro,
  } = usePassageiro(handleSessaoExpirada);

  const logado = token !== null || sessaoExpirada;

  function runComCliente(acao: (cliente: ClienteDaApi) => Promise<void>): void {
    if (token !== null && config.ok) {
      void acao(createClienteDaApi(enviar, config.config.apiUrl, token));
    }
  }

  function nextIdMensagem(): string {
    contadorDeMensagens.current += 1;
    return `msg-${String(contadorDeMensagens.current)}`;
  }

  function startSessao(novoToken: string): void {
    setToken(novoToken);
    setSessaoExpirada(false);
    setAcessoVirado(false);
    if (config.ok) {
      void loadPassageiro(createClienteDaApi(enviar, config.config.apiUrl, novoToken));
    }
    window.scrollTo({ top: 0 });
  }

  function showAcesso(): void {
    setChatAberto(false);
    setAcessoVirado(true);
    const acesso = document.getElementById('acesso');
    acesso?.scrollIntoView({ block: 'center' });
    acesso?.querySelector('input')?.focus({ preventScroll: true });
  }

  function askAgente(pedido?: string): void {
    if (pedido !== undefined && !enviandoRef.current) {
      setPergunta(pedido);
    }
    setChatAberto(true);
  }

  function releasePedidos(): void {
    geracaoDaConversa.current += 1;
    enviandoRef.current = false;
    atualizandoRef.current = false;
    setEnviando(false);
    setAtualizandoResumo(false);
  }

  function finishSessao(): void {
    releasePedidos();
    setToken(null);
    setSessaoExpirada(false);
    setChatAberto(false);
    setResumo(null);
    setTetoTexto(TETO_PADRAO_TEXTO);
    setMensagens([]);
    setPergunta('');
    setErroChat(null);
    setErroResumo(null);
    clearPassageiro();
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
    releasePedidos();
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
      if (geracaoDaConversa.current === geracao) {
        atualizandoRef.current = false;
        setAtualizandoResumo(false);
      }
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
        const { resposta, resumo: resumoFinal, oferta } = resultado.resposta;
        saveMensagem({
          id: idDaResposta,
          autor: 'agente',
          texto: resposta,
          etapas,
          ...(oferta === undefined ? {} : { oferta: { tarefaId: tarefaAtual, dados: oferta } }),
        });
        if (resposta === '' && oferta === undefined) {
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
      if (geracaoDaConversa.current === geracao) {
        enviandoRef.current = false;
        setEnviando(false);
      }
    }
  }

  function renderOferta({ tarefaId, dados }: NonNullable<MensagemDoChat['oferta']>) {
    return (
      <CartaoDaOferta
        oferta={dados}
        reserva={passageiro?.reservas.find(({ id }) => id === dados.id)}
        saldoCentavos={passageiro?.saldoCentavos ?? null}
        reservando={emAndamento === dados.id}
        desabilitado={emAndamento !== null || sessaoExpirada}
        erro={erroDaOferta?.ofertaId === dados.id ? erroDaOferta.mensagem : null}
        onReservar={() => {
          runComCliente((cliente) => reservePasseio(cliente, tarefaId, dados.id));
        }}
      />
    );
  }

  return (
    <div className="pagina-aplicacao">
      <header className="topo">
        <div className="barra-topo">
          <Marca />
          <nav className="acoes-topo" aria-label="Sua conta">
            {logado ? (
              <>
                <a className="botao-topo" href="#meus-passeios">
                  Meus passeios
                </a>
                <span className="selo-saldo" aria-live="polite">
                  Saldo{' '}
                  <strong>
                    {passageiro === null ? '...' : formatReais(passageiro.saldoCentavos)}
                  </strong>
                </span>
                <button
                  type="button"
                  className="botao-secundario"
                  onClick={() => {
                    finishSessao();
                    window.scrollTo({ top: 0 });
                  }}
                >
                  Sair
                </button>
              </>
            ) : (
              <>
                <a className="botao-topo" href="#passeios">
                  Passeios
                </a>
                <button type="button" className="botao-secundario" onClick={showAcesso}>
                  Login
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      <div className="capa">
        <Paisagem />
        <div className={logado ? 'capa-conteudo' : 'capa-conteudo capa-com-acesso'}>
          <div className="capa-texto">
            <h1>{logado ? 'Boa estadia em Florianópolis!' : 'Florianópolis espera por você.'}</h1>
            <p>
              {logado
                ? 'Sua viagem já começou. Falta só escolher os passeios.'
                : 'Voe com a Astra e peça ao nosso agente um passeio que caiba no seu dia.'}
            </p>
          </div>
          {!logado && (
            <CartaoDeAcesso
              config={config}
              enviar={enviar}
              virado={acessoVirado}
              onVirar={setAcessoVirado}
              onEntrar={startSessao}
            />
          )}
        </div>
      </div>

      <main className="conteudo-principal">
        {logado && <CartaoViagem agora={aberturaDaPagina} />}
        {logado && (
          <MeusPasseios
            passageiro={passageiro}
            erro={erroDoPassageiro}
            cancelando={emAndamento}
            desabilitado={sessaoExpirada}
            onCancelar={(reservaId) => {
              runComCliente((cliente) => cancelReserva(cliente, reservaId));
            }}
            onRecarregar={() => {
              runComCliente(loadPassageiro);
            }}
          />
        )}
        <BuscaDeViagem agora={aberturaDaPagina} onPedir={askAgente} />
        <Vitrine
          onPedir={askAgente}
          onAbrirChat={() => {
            askAgente();
          }}
        />
      </main>

      <footer className="rodape">
        Astra é uma companhia aérea fictícia, criada para demonstração. Viagem, voos, saldo e
        reservas são simulados, e as consultas do agente usam USDC de teste na Base Sepolia.
      </footer>

      <aside className="chat-flutuante" aria-label="Chat com o agente">
        {!chatAberto && (
          <button
            type="button"
            className="chat-abrir"
            onClick={() => {
              askAgente();
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
            </svg>
            Agente Astra
          </button>
        )}
        {chatAberto && !logado && (
          <section className="chat-janela chat-convite" aria-labelledby="titulo-convite">
            <div className="chat-cabecalho">
              <h2 id="titulo-convite" className="chat-titulo">
                Agente Astra
              </h2>
              <button
                type="button"
                className="chat-fechar"
                aria-label="Minimizar chat"
                onClick={() => {
                  setChatAberto(false);
                }}
              >
                <span aria-hidden="true">–</span>
              </button>
            </div>
            <div className="chat-conversa">
              <p className="mensagem mensagem-agente">
                Oi! Eu encontro passeios que cabem no seu horário e no seu saldo. Entre na sua conta
                para a gente conversar.
              </p>
              {pergunta !== '' && (
                <p className="mensagem-nota">Seu pedido fica guardado: “{pergunta}”</p>
              )}
              <button type="button" className="botao-primario" onClick={showAcesso}>
                Entrar para conversar
              </button>
            </div>
          </section>
        )}
        {chatAberto && logado && (
          <Chat
            mensagens={mensagens}
            pergunta={pergunta}
            enviando={enviando}
            erro={erroChat}
            sessaoExpirada={sessaoExpirada}
            podeIniciarNovaConversa={resumo !== null || mensagens.length > 0}
            onPerguntaChange={setPergunta}
            onEnviar={() => {
              void sendPergunta();
            }}
            onNovaConversa={resetConversa}
            onEntrarNovamente={() => {
              finishSessao();
              setAcessoVirado(true);
              window.scrollTo({ top: 0 });
            }}
            onFechar={() => {
              setChatAberto(false);
            }}
            renderOferta={renderOferta}
          >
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
          </Chat>
        )}
      </aside>
    </div>
  );
}
