export interface PropsDoCartaoViagem {
  readonly agora?: Date;
}

const DIAS_DE_ESTADIA = 10;

function formatDataCurta(data: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(data);
}

export function CartaoViagem({ agora = new Date() }: PropsDoCartaoViagem) {
  const volta = new Date(agora.getTime() + DIAS_DE_ESTADIA * 24 * 60 * 60 * 1000);

  return (
    <section className="cartao-viagem" aria-labelledby="titulo-viagem">
      <div className="viagem-cabecalho">
        <div>
          <p className="etiqueta-secao">Minhas Viagens · Em andamento</p>
          <h1 id="titulo-viagem" className="viagem-rota">
            São Paulo (GRU) <span aria-hidden="true">→</span> Florianópolis (FLN)
          </h1>
        </div>
        <span className="selo-reserva">Reserva FLN402</span>
      </div>

      <dl className="viagem-detalhes">
        <div>
          <dt>Chegada</dt>
          <dd>{formatDataCurta(agora)} (hoje)</dd>
        </div>
        <div>
          <dt>Volta prevista</dt>
          <dd>{formatDataCurta(volta)}</dd>
        </div>
        <div>
          <dt>Destino</dt>
          <dd>Florianópolis, SC</dd>
        </div>
      </dl>

      <p className="viagem-nota">
        Viagem e atrações simuladas para demonstração. O que você escrever no chat define o pedido
        do roteiro.
      </p>
    </section>
  );
}
