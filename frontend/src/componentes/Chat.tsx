import { useEffect, useRef } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { LIMITE_DA_PERGUNTA } from '../api/cliente.js';
import type { EtapaDoAgente, Oferta } from '../api/cliente.js';
import { describeAndamento } from '../dominio/etapa.js';
import { TextoSeguro } from './TextoSeguro.js';

export interface MensagemDoChat {
  readonly id: string;
  readonly autor: 'voce' | 'agente';
  readonly texto: string;
  readonly etapas?: readonly EtapaDoAgente[];
  readonly interrompida?: boolean;
  readonly oferta?: { readonly tarefaId: string; readonly dados: Oferta };
}

export interface SugestaoDePedido {
  readonly titulo: string;
  readonly texto: string;
}

export interface PropsDoChat {
  readonly mensagens: readonly MensagemDoChat[];
  readonly pergunta: string;
  readonly enviando: boolean;
  readonly erro: string | null;
  readonly sessaoExpirada: boolean;
  readonly podeIniciarNovaConversa: boolean;
  readonly onPerguntaChange: (valor: string) => void;
  readonly onEnviar: () => void;
  readonly onNovaConversa: () => void;
  readonly onEntrarNovamente: () => void;
  readonly onFechar: () => void;
  readonly renderOferta: (oferta: NonNullable<MensagemDoChat['oferta']>) => ReactNode;
  readonly children?: ReactNode;
}

export const SUGESTOES_DE_PEDIDO: readonly SugestaoDePedido[] = [
  {
    titulo: 'Passeio hoje com horário apertado',
    texto:
      'Somos quatro, saímos do museu histórico às 14h e queremos fazer um passeio de barco hoje.',
  },
  {
    titulo: 'Comparar preços na próxima semana',
    texto: 'Quero comparar preços de passeio de barco na próxima semana.',
  },
  {
    titulo: 'Conhecer os passeios de barco',
    texto: 'Quais passeios de barco vocês têm e até que data?',
  },
];

export function Chat({
  mensagens,
  pergunta,
  enviando,
  erro,
  sessaoExpirada,
  podeIniciarNovaConversa,
  onPerguntaChange,
  onEnviar,
  onNovaConversa,
  onEntrarNovamente,
  onFechar,
  renderOferta,
  children,
}: PropsDoChat) {
  const conversa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    campo.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (conversa.current !== null) {
      conversa.current.scrollTop = conversa.current.scrollHeight;
    }
  }, [mensagens, erro, enviando]);

  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    onEnviar();
  }

  const visiveis = mensagens.filter(
    ({ autor, texto, interrompida }) => autor === 'voce' || texto !== '' || interrompida === true,
  );
  const podeEnviar = !enviando && !sessaoExpirada && pergunta.trim().length > 0;

  return (
    <section className="chat-janela" aria-labelledby="titulo-assistente">
      <div className="chat-cabecalho">
        <div>
          <h2 id="titulo-assistente" className="chat-titulo">
            Agente Astra
          </h2>
          <p>Passeios em Florianópolis</p>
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
        <button
          type="button"
          className="chat-fechar"
          aria-label="Minimizar chat"
          onClick={onFechar}
        >
          <span aria-hidden="true">–</span>
        </button>
      </div>

      <div ref={conversa} className="chat-conversa">
        {sessaoExpirada && (
          <div role="alert" className="alerta-aviso alerta-sessao">
            <span>Sua sessão expirou. Entre novamente para iniciar uma nova conversa.</span>
            <button type="button" className="botao-primario" onClick={onEntrarNovamente}>
              Entrar novamente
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
              {visiveis.map((mensagem) => (
                <li
                  key={mensagem.id}
                  className={
                    mensagem.autor === 'voce'
                      ? 'mensagem mensagem-voce'
                      : 'mensagem mensagem-agente'
                  }
                >
                  <p className="mensagem-autor">
                    {mensagem.autor === 'voce' ? 'Você' : 'Assistente Astra'}
                  </p>
                  {mensagem.autor === 'agente' ? (
                    <>
                      {mensagem.texto !== '' && <TextoSeguro texto={mensagem.texto} />}
                      {mensagem.interrompida === true && (
                        <p className="mensagem-nota">Resposta interrompida antes do fim.</p>
                      )}
                      {mensagem.etapas?.some(
                        ({ acao, situacao }) =>
                          acao === 'bilheteria' && (situacao === 'paga' || situacao === 'repetida'),
                      ) === true &&
                        mensagem.texto !== '' &&
                        mensagem.oferta === undefined && (
                          <p className="mensagem-nota">
                            Vagas e preços consultados nesta conversa. Nenhum lugar foi reservado.
                          </p>
                        )}
                      {mensagem.oferta !== undefined && renderOferta(mensagem.oferta)}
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
            ? describeAndamento(mensagens.at(-1)?.etapas ?? [])
            : mensagens.at(-1)?.autor === 'agente' &&
              erro === null &&
              'A resposta do agente está pronta.'}
        </p>

        {erro !== null && (
          <div role="alert" className="alerta-erro">
            {erro}
          </div>
        )}
      </div>

      <form className="chat-formulario" onSubmit={handleSubmit}>
        <label htmlFor="campo-pergunta" className="leitor-de-tela">
          Descreva seu pedido de roteiro
        </label>
        <textarea
          ref={campo}
          id="campo-pergunta"
          className="chat-entrada"
          rows={2}
          maxLength={LIMITE_DA_PERGUNTA}
          placeholder="Ex.: Somos quatro e queremos um passeio de barco hoje."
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
      {children}
    </section>
  );
}
