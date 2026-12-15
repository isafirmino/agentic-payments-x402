export interface PropsDoCartaoViagem {
  readonly agora?: Date;
}

const DIAS_DE_ESTADIA = 10;
const BARRAS = [3, 1, 2, 1, 4, 1, 1, 3, 2, 1, 3, 1, 1, 2, 4, 1, 2, 1, 3, 1, 1, 4, 1, 2, 3, 1, 2, 1];

function formatDataCurta(data: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(data);
}

function CodigoDeBarras() {
  let posicao = 0;
  return (
    <svg
      className="bilhete-barras"
      viewBox="0 0 84 30"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {BARRAS.map((largura, indice) => {
        const inicio = posicao;
        posicao += largura + 1.1;
        return <rect key={inicio} x={inicio} y="0" width={largura} height={indice % 2 ? 30 : 28} />;
      })}
    </svg>
  );
}

export function CartaoViagem({ agora = new Date() }: PropsDoCartaoViagem) {
  const volta = new Date(agora.getTime() + DIAS_DE_ESTADIA * 24 * 60 * 60 * 1000);

  return (
    <section className="bilhete" aria-labelledby="titulo-viagem">
      <div className="bilhete-principal">
        <div className="bilhete-faixa">
          <h2 id="titulo-viagem">Viagem em andamento</h2>
          <span>Cartão de embarque</span>
        </div>

        <div className="bilhete-rota">
          <div>
            <p className="bilhete-codigo">GRU</p>
            <p className="bilhete-cidade">São Paulo</p>
            <p className="bilhete-hora">08:10</p>
          </div>
          <div className="bilhete-trajeto" aria-hidden="true">
            <span>1h15 · direto</span>
            <svg viewBox="0 0 200 24" preserveAspectRatio="none">
              <path d="M4 12 H196" />
            </svg>
            <svg className="bilhete-aviao" viewBox="0 0 24 24">
              <path d="M21 12c0-.9-.8-1.6-1.8-1.6h-5L9.6 3H7.4l2.3 7.4H5.2L3.6 8.2H2l1 3.8-1 3.8h1.6l1.6-2.2h4.5L7.4 21h2.2l4.6-7.4h5c1 0 1.8-.7 1.8-1.6z" />
            </svg>
          </div>
          <div className="bilhete-destino">
            <p className="bilhete-codigo">FLN</p>
            <p className="bilhete-cidade">Florianópolis</p>
            <p className="bilhete-hora">09:25</p>
          </div>
        </div>

        <dl className="bilhete-dados">
          <div>
            <dt>Passageiro</dt>
            <dd>Convidado Astra</dd>
          </div>
          <div>
            <dt>Voo</dt>
            <dd>AS 402</dd>
          </div>
          <div>
            <dt>Chegada</dt>
            <dd>{formatDataCurta(agora)} (hoje)</dd>
          </div>
          <div>
            <dt>Portão</dt>
            <dd>12</dd>
          </div>
          <div>
            <dt>Assento</dt>
            <dd>14A</dd>
          </div>
        </dl>
      </div>

      <div className="bilhete-canhoto">
        <dl>
          <div>
            <dt>Reserva</dt>
            <dd className="bilhete-reserva">FLN402</dd>
          </div>
          <div>
            <dt>Volta prevista</dt>
            <dd>{formatDataCurta(volta)}</dd>
          </div>
        </dl>
        <CodigoDeBarras />
      </div>
    </section>
  );
}
