import type { ReactNode, SyntheticEvent } from 'react';
import { LIMITE_DA_PERGUNTA } from '../api/cliente.js';
import { TextoSeguro } from './TextoSeguro.js';

export interface MensagemDoChat {
  readonly id: string;
  readonly autor: 'voce' | 'agente';
  readonly texto: string;
}

export interface PropsDoChat {
  readonly mensagens: readonly MensagemDoChat[];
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

export const SUGESTOES_DE_PEDIDO: readonly { readonly titulo: string; readonly texto: string }[] = [
  {
    titulo: 'Passeio hoje com horário apertado',
    texto: 'Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje.',
  },
  {
    titulo: 'Comparar preços na próxima semana',
    texto: 'Quero comparar preços de passeio de barco na próxima semana.',
  },
  {
    titulo: 'Consultar cobertura gratuita',
    texto: 'Quais passeios de barco vocês cobrem e até que data?',
  },
];

export function Chat({
  mensagens,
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
  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    onEnviar();
  }

  const podeEnviar = !enviando && !sessaoExpirada && pergunta.trim().length > 0;

  return (
    <section className="cartao-chat" aria-labelledby="titulo-assistente">
      <div className="chat-cabecalho">
        <div>
          <p className="etiqueta-secao">Concierge no destino</p>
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

      <div className="chat-mensagens" aria-live="polite">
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
                  <TextoSeguro texto={mensagem.texto} />
                ) : (
                  <p className="mensagem-texto">{mensagem.texto}</p>
                )}
              </li>
            ))}
          </ol>
        )}

        {enviando && (
          <p role="status" className="chat-espera">
            Consultando o assistente e verificando informações... Isso pode levar alguns instantes.
          </p>
        )}
      </div>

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
          id="campo-pergunta"
          className="chat-entrada"
          rows={3}
          maxLength={LIMITE_DA_PERGUNTA}
          placeholder="Ex.: Somos quatro, saímos do museu às 14h e queremos fazer um passeio de barco hoje."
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
