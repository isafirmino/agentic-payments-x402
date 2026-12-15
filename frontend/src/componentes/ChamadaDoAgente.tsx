import { SUGESTOES_DE_PEDIDO } from './Chat.js';

export interface PropsDaChamada {
  readonly onAbrir: (texto?: string) => void;
}

export function ChamadaDoAgente({ onAbrir }: PropsDaChamada) {
  return (
    <section className="chamada" aria-labelledby="titulo-chamada">
      <button
        type="button"
        className="chamada-botao"
        onClick={() => {
          onAbrir();
        }}
      >
        <span className="chamada-icone" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
          </svg>
        </span>
        <span className="chamada-texto">
          <span>Procurando algo para agora ou quer ajuda para se programar?</span>{' '}
          <strong>Fale com nosso agente!</strong>
        </span>
        <span className="chamada-seta" aria-hidden="true">
          →
        </span>
      </button>

      <h2 id="titulo-chamada" className="secao-titulo">
        Comece por uma destas ideias
      </h2>
      <div className="ideias">
        {SUGESTOES_DE_PEDIDO.map((sugestao) => (
          <button
            key={sugestao.titulo}
            type="button"
            className={`ideia ideia-${sugestao.tema}`}
            onClick={() => {
              onAbrir(sugestao.texto);
            }}
          >
            <span className="ideia-selo">{sugestao.selo}</span>
            <span className="ideia-titulo">{sugestao.titulo}</span>
            <span className="ideia-texto">{sugestao.texto}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
