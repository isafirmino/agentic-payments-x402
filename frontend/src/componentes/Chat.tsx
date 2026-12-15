import { useEffect, useRef } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { LIMITE_DA_PERGUNTA } from '../api/cliente.js';
import type { Compra, EtapaDoAgente } from '../api/cliente.js';
import { EtapasDoAgente } from './EtapasDoAgente.js';
import { TextoSeguro } from './TextoSeguro.js';

export interface MensagemDoChat {
  readonly id: string;
  readonly autor: 'voce' | 'agente';
  readonly texto: string;
  readonly etapas?: readonly EtapaDoAgente[];
  readonly gasto?: string;
  readonly interrompida?: boolean;
}

export interface SugestaoDePedido {
  readonly titulo: string;
  readonly texto: string;
  readonly selo: string;
  readonly tema: 'barco' | 'agenda' | 'gratis';
}

export interface PropsDoChat {
  readonly mensagens: readonly MensagemDoChat[];
  readonly compras: readonly Compra[];
  readonly pergunta: string;
  readonly enviando: boolean;
  readonly erro: string | null;
  readonly sessaoExpirada: boolean;
  readonly processandoLogin: boolean;
  readonly podeIniciarNovaConversa: boolean;
  readonly opcoesAvancadas?: ReactNode;
  readonly onPerguntaChange: (valor: string) => void;
  readonly onEnviar: () => void;
  readonly onNovaConversa: () => void;
  readonly onEntrarNovamente: () => void;
}

export const SUGESTOES_DE_PEDIDO: readonly SugestaoDePedido[] = [
  {
    titulo: 'Passeio hoje com horário apertado',
    texto:
      'Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje.',
    selo: 'Para hoje',
    tema: 'barco',
  },
  {
    titulo: 'Comparar preços na próxima semana',
    texto: 'Quero comparar preços de passeio de barco na próxima semana.',
    selo: 'Para se programar',
    tema: 'agenda',
  },
  {
    titulo: 'Consultar cobertura gratuita',
    texto: 'Quais passeios de barco vocês cobrem e até que data?',
    selo: 'Sem gastar nada',
    tema: 'gratis',
  },
];

export function Chat({
  mensagens,
  compras,
  pergunta,
  enviando,
  erro,
  sessaoExpirada,
  processandoLogin,
  podeIniciarNovaConversa,
  opcoesAvancadas,
  onPerguntaChange,
  onEnviar,
  onNovaConversa,
  onEntrarNovamente,
}: PropsDoChat) {
  const secao = useRef<HTMLElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    campo.current?.focus({ preventScroll: true });
    secao.current?.scrollIntoView({ block: 'start' });
  }, []);

  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    onEnviar();
  }

  const podeEnviar = !enviando && !sessaoExpirada && pergunta.trim().length > 0;

  return (
    <section ref={secao} className="cartao-chat" aria-labelledby="titulo-assistente">
      <div className="chat-cabecalho">
        <div>
          <p className="etiqueta-secao">Agente Astra</p>
          <h2 id="titulo-assistente" className="chat-titulo">
            Assistente de Passeios em Florianópolis
          </h2>
        </div>
        {podeIniciarNovaConversa && (
          <button
            type="button"
            className="botao-contorno"
            onClick={onNovaConversa}
            disabled={enviando || sessaoExpirada}
          >
            Nova conversa
          </button>
        )}
      </div>

      {sessaoExpirada && (
        <div role="alert" className="alerta-aviso alerta-sessao">
          <span>Sua sessão expirou. Entre novamente para iniciar uma nova conversa.</span>
          <button
            type="button"
            className="botao-primario"
            disabled={processandoLogin}
            onClick={onEntrarNovamente}
          >
            {processandoLogin ? 'Redirecionando...' : 'Entrar novamente'}
          </button>
        </div>
      )}

      <div className="chat-mensagens">
        {mensagens.length === 0 ? (
          <div className="chat-vazio">
            <p className="chat-boas-vindas">
              Descreva o tamanho do grupo, o horário e o tipo de passeio que você quer encaixar na
              sua estadia. Se preferir, escolha um exemplo abaixo para preencher o campo:
            </p>
            <div className="sugestoes-lista">
              {SUGESTOES_DE_PEDIDO.map((sugestao) => (
                <button
                  key={sugestao.titulo}
                  type="button"
                  className="botao-sugestao"
                  disabled={enviando || sessaoExpirada}
                  onClick={() => {
                    onPerguntaChange(sugestao.texto);
                  }}
                >
                  <span className="sugestao-titulo">{sugestao.titulo}</span>
                  <span className="sugestao-texto">{sugestao.texto}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="lista-mensagens">
            {mensagens.map((mensagem) => (
              <li
                key={mensagem.id}
                className={
                  mensagem.autor === 'voce' ? 'mensagem mensagem-voce' : 'mensagem mensagem-agente'
                }
              >
                <p className="mensagem-autor">
                  {mensagem.autor === 'voce' ? 'Você' : 'Assistente Astra'}
                </p>
                {mensagem.autor === 'agente' ? (
                  <>
                    <EtapasDoAgente etapas={mensagem.etapas ?? []} compras={compras} />
                    {mensagem.texto !== '' && <TextoSeguro texto={mensagem.texto} />}
                    {mensagem.interrompida === true && (
                      <p className="mensagem-gasto">Resposta interrompida antes do fim.</p>
                    )}
                    {mensagem.gasto !== undefined && (
                      <p className="mensagem-gasto">{mensagem.gasto}</p>
                    )}
                  </>
                ) : (
                  <p className="mensagem-texto">{mensagem.texto}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      <p role="status" className={enviando ? 'chat-espera' : 'leitor-de-tela'}>
        {enviando
          ? 'O agente está trabalhando no seu pedido. Isso pode levar alguns instantes.'
          : mensagens.at(-1)?.autor === 'agente' &&
            erro === null &&
            'A resposta do agente está pronta.'}
      </p>

      {erro !== null && (
        <div role="alert" className="alerta-erro">
          {erro}
        </div>
      )}

      {opcoesAvancadas}

      <form className="chat-formulario" onSubmit={handleSubmit}>
        <label htmlFor="campo-pergunta" className="leitor-de-tela">
          Descreva seu pedido de roteiro
        </label>
        <textarea
          ref={campo}
          id="campo-pergunta"
          className="chat-entrada"
          rows={3}
          maxLength={LIMITE_DA_PERGUNTA}
          placeholder="Ex.: Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje."
          value={pergunta}
          disabled={enviando || sessaoExpirada}
          onChange={(evento) => {
            onPerguntaChange(evento.target.value);
          }}
        />
        <div className="chat-rodape-form">
          <span className="contador-caracteres">
            {pergunta.length}/{LIMITE_DA_PERGUNTA}
          </span>
          <button type="submit" className="botao-primario" disabled={!podeEnviar}>
            {enviando ? 'Enviando...' : 'Enviar pedido'}
          </button>
        </div>
      </form>
    </section>
  );
}
