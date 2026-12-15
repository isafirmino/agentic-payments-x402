export interface PropsDaTelaEntrada {
  readonly processando: boolean;
  readonly erro: string | null;
  readonly desabilitado: boolean;
  readonly onEntrar: () => void;
}

export function TelaEntrada({ processando, erro, desabilitado, onEntrar }: PropsDaTelaEntrada) {
  return (
    <div className="pagina-entrada">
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
        <span className="selo-ambiente">Ambiente simulado · Base Sepolia</span>
      </header>

      <main className="entrada-conteudo">
        <section className="cartao-entrada" aria-labelledby="titulo-entrada">
          <p className="etiqueta-secao">Minhas Viagens</p>
          <h1 id="titulo-entrada" className="entrada-titulo">
            Acesse sua viagem a Florianópolis
          </h1>
          <p className="entrada-texto">
            Entre com sua conta convidada para acompanhar sua estadia e usar o Assistente de
            Passeios com consultas x402 dentro do orçamento que você definir fora do chat.
          </p>

          <ul className="lista-seguranca">
            <li>
              Acesso exclusivo para contas convidadas no Amazon Cognito, sem cadastro público.
            </li>
            <li>Autenticação com senha e aplicativo autenticador (MFA obrigatória).</li>
            <li>Viagem e atrações fictícias; pagamentos em USDC de teste na Base Sepolia.</li>
          </ul>

          {erro !== null && (
            <div role="alert" className="alerta-erro">
              {erro}
            </div>
          )}

          <button
            type="button"
            className="botao-primario"
            onClick={onEntrar}
            disabled={desabilitado || processando}
          >
            {processando ? 'Concluindo entrada...' : 'Entrar com conta convidada'}
          </button>
        </section>
      </main>
    </div>
  );
}
