import { formatReais } from '../dominio/reais.js';
import { PASSEIOS } from '../dominio/vitrine.js';
import { Ilustracao } from './Ilustracao.js';

export interface PropsDaVitrine {
  readonly onPedir: (pedido: string) => void;
  readonly onAbrirChat: () => void;
}

export function Vitrine({ onPedir, onAbrirChat }: PropsDaVitrine) {
  return (
    <>
      <section className="chamada" aria-labelledby="titulo-chamada">
        <div>
          <h2 id="titulo-chamada">Procurando algo para agora ou quer ajuda para se programar?</h2>
          <p>
            O agente Astra confere de uma vez as vagas de vários passeios e diz qual cabe no seu
            horário.
          </p>
        </div>
        <button type="button" className="botao-sol" onClick={onAbrirChat}>
          Fale com nosso agente!
        </button>
      </section>

      <section id="passeios" className="passeios" aria-labelledby="titulo-passeios">
        <h2 id="titulo-passeios" className="secao-titulo">
          Florianópolis está te esperando
        </h2>
        <p className="secao-texto">Escolha um passeio e veja com o agente se ainda há vaga.</p>
        <ul className="passeios-lista">
          {PASSEIOS.map(({ id, nome, descricao, selo, precoMinimoCentavos, tema, pedido }) => (
            <li key={id} className="passeio">
              <div className="passeio-imagem">
                <Ilustracao tema={tema} />
                <span className="passeio-selo">{selo}</span>
              </div>
              <div className="passeio-corpo">
                <h3>{nome}</h3>
                <p className="passeio-descricao">{descricao}</p>
                <p className="passeio-preco">
                  <span>A partir de</span> <strong>{formatReais(precoMinimoCentavos)}</strong>{' '}
                  <span>por pessoa</span>
                </p>
                <button
                  type="button"
                  className="botao-primario"
                  aria-label={`Ver horários: ${nome}`}
                  onClick={() => {
                    onPedir(pedido);
                  }}
                >
                  Ver horários
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
