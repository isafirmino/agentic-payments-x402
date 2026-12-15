import { Marca } from './Marca.js';
import { Paisagem } from './Paisagem.js';

export interface PropsDaTelaEntrada {
  readonly processando: boolean;
  readonly erro: string | null;
  readonly desabilitado: boolean;
  readonly onEntrar: () => void;
}

export function TelaEntrada({ processando, erro, desabilitado, onEntrar }: PropsDaTelaEntrada) {
  return (
    <div className="pagina-entrada">
      <Paisagem />
      <header className="barra-topo">
        <Marca />
        <span className="selo-ambiente">Demonstração · dados fictícios</span>
      </header>

      <main className="entrada-conteudo">
        <div className="entrada-chamada">
          <h1>Florianópolis espera por você.</h1>
          <p>
            Veja sua viagem e peça ao nosso agente um passeio que caiba no seu dia. Ele procura,
            compara e responde dentro do limite que você definir.
          </p>
        </div>

        <section className="cartao-entrada" aria-labelledby="titulo-entrada">
          <p className="etiqueta-secao">Minhas Viagens</p>
          <h2 id="titulo-entrada" className="entrada-titulo">
            Acesse sua viagem
          </h2>
          <p className="entrada-texto">
            O acesso é só para contas convidadas. Você entra com senha em uma página segura.
          </p>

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
          <p className="entrada-nota">
            Viagem e atrações fictícias. Pagamentos em USDC de teste na Base Sepolia.
          </p>
        </section>
      </main>
    </div>
  );
}
