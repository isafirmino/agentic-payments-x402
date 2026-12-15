import type { Passageiro } from '../api/cliente.js';
import { formatDia, formatPessoas, formatReais } from '../dominio/reais.js';

export interface PropsDosMeusPasseios {
  readonly passageiro: Passageiro | null;
  readonly erro: string | null;
  readonly cancelando: string | null;
  readonly desabilitado: boolean;
  readonly onCancelar: (reservaId: string) => void;
  readonly onRecarregar: () => void;
}

export function MeusPasseios({
  passageiro,
  erro,
  cancelando,
  desabilitado,
  onCancelar,
  onRecarregar,
}: PropsDosMeusPasseios) {
  return (
    <section id="meus-passeios" className="meus-passeios" aria-labelledby="titulo-reservas">
      <h2 id="titulo-reservas" className="secao-titulo">
        Meus passeios
      </h2>
      {erro !== null && (
        <div role="alert" className="alerta-erro alerta-sessao">
          <span>{erro}</span>
          <button
            type="button"
            className="botao-contorno"
            disabled={desabilitado}
            onClick={onRecarregar}
          >
            Ver de novo
          </button>
        </div>
      )}
      {passageiro === null && erro === null && <p>Buscando seu saldo e suas reservas...</p>}
      {passageiro?.reservas.length === 0 && (
        <p className="secao-texto">
          Nenhum passeio reservado ainda. Conte ao agente o que você quer fazer hoje.
        </p>
      )}
      {passageiro !== null && passageiro.reservas.length > 0 && (
        <ul className="reservas-lista">
          {passageiro.reservas.toReversed().map((reserva) => (
            <li key={reserva.id} className={`reserva reserva-${reserva.estado}`}>
              <div>
                <p className="reserva-nome">{reserva.nome}</p>
                <p>
                  {formatDia(reserva.data)} às <strong>{reserva.horario}</strong> ·{' '}
                  {formatPessoas(reserva.pessoas)} · {formatReais(reserva.totalCentavos)}
                </p>
              </div>
              <div className="reserva-canhoto">
                <p className="reserva-codigo">{reserva.codigo}</p>
                {reserva.estado === 'cancelada' ? (
                  <p>Cancelada</p>
                ) : (
                  <button
                    type="button"
                    className="botao-contorno botao-pequeno"
                    aria-label={`Cancelar reserva ${reserva.codigo}`}
                    disabled={cancelando !== null || desabilitado}
                    onClick={() => {
                      onCancelar(reserva.id);
                    }}
                  >
                    {cancelando === reserva.id ? 'Cancelando...' : 'Cancelar'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="entrada-nota">
        Reservas simuladas, pagas com saldo fictício. Cancelar antes do horário devolve o valor.
      </p>
    </section>
  );
}
