import type { Oferta, ReservaDePasseio } from '../api/cliente.js';
import { formatDia, formatPessoas, formatReais } from '../dominio/reais.js';

export interface PropsDoCartaoDaOferta {
  readonly oferta: Oferta;
  readonly reserva: ReservaDePasseio | undefined;
  readonly saldoCentavos: number | null;
  readonly reservando: boolean;
  readonly desabilitado: boolean;
  readonly erro: string | null;
  readonly onReservar: () => void;
}

export function CartaoDaOferta({
  oferta,
  reserva,
  saldoCentavos,
  reservando,
  desabilitado,
  erro,
  onReservar,
}: PropsDoCartaoDaOferta) {
  const semSaldo = saldoCentavos !== null && saldoCentavos < oferta.totalCentavos;
  return (
    <section className="oferta" aria-label={`Passeio indicado: ${oferta.nome}`}>
      <p className="oferta-nome">{oferta.nome}</p>
      <p>
        {formatDia(oferta.data)} às <strong>{oferta.horario}</strong> ·{' '}
        {formatPessoas(oferta.pessoas)}
      </p>
      <p className="oferta-total">
        <strong>{formatReais(oferta.totalCentavos)}</strong>{' '}
        <span>({formatReais(oferta.precoPorPessoaCentavos)} por pessoa)</span>
      </p>
      <div aria-live="polite">
        {reserva?.estado === 'confirmada' && (
          <p className="oferta-confirmada">Reserva confirmada · {reserva.codigo}</p>
        )}
        {reserva?.estado === 'cancelada' && <p>Reserva cancelada. O valor voltou ao saldo.</p>}
        {reserva === undefined && semSaldo && <p>Seu saldo não cobre este passeio.</p>}
      </div>
      {reserva === undefined && !semSaldo && (
        <>
          <button
            type="button"
            className="botao-sol"
            disabled={reservando || desabilitado}
            onClick={onReservar}
          >
            {reservando ? 'Reservando...' : 'Reservar'}
          </button>
          <p className="oferta-nota">O valor só sai do seu saldo quando você toca em Reservar.</p>
        </>
      )}
      {erro !== null && (
        <p role="alert" className="alerta-erro">
          {erro}
        </p>
      )}
    </section>
  );
}
