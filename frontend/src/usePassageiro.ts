import { useRef, useState } from 'react';
import type { ClienteDaApi, Passageiro, ResultadoDoPassageiro } from './api/cliente.js';

const ERRO_SEM_CONFIRMACAO =
  'Não recebemos a confirmação. Toque de novo: a mesma reserva nunca é cobrada duas vezes.';

export interface ErroDaOferta {
  readonly ofertaId: string;
  readonly mensagem: string;
}

export function usePassageiro(onSessaoExpirada: () => void) {
  const [passageiro, setPassageiro] = useState<Passageiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erroDaOferta, setErroDaOferta] = useState<ErroDaOferta | null>(null);
  const [emAndamento, setEmAndamento] = useState<string | null>(null);
  const geracao = useRef(0);
  const ocupado = useRef(false);

  async function runPedido(
    id: string,
    pedir: () => Promise<ResultadoDoPassageiro>,
    onFalha: (mensagem: string, incerto: boolean) => void,
  ): Promise<void> {
    if (ocupado.current) {
      return;
    }
    ocupado.current = true;
    setEmAndamento(id);
    const atual = geracao.current;
    const resultado = await pedir();
    if (geracao.current !== atual) {
      return;
    }
    ocupado.current = false;
    setEmAndamento(null);
    if (resultado.ok) {
      setPassageiro(resultado.passageiro);
      setErro(null);
      setErroDaOferta(null);
    } else if (resultado.motivo === 'nao_autenticado') {
      onSessaoExpirada();
    } else {
      onFalha(resultado.mensagem, resultado.motivo === 'incerto');
    }
  }

  async function refreshSaldo(cliente: ClienteDaApi): Promise<void> {
    const atual = geracao.current;
    ocupado.current = true;
    const resultado = await cliente.getPassageiro();
    if (geracao.current === atual) {
      ocupado.current = false;
      if (resultado.ok) {
        setPassageiro(resultado.passageiro);
      }
    }
  }

  return {
    passageiro,
    erro,
    erroDaOferta,
    emAndamento,
    loadPassageiro: (cliente: ClienteDaApi) =>
      runPedido('passageiro', cliente.getPassageiro, (mensagem) => {
        setErro(mensagem);
      }),
    reservePasseio: (cliente: ClienteDaApi, tarefaId: string, ofertaId: string) =>
      runPedido(
        ofertaId,
        () => cliente.createReserva(tarefaId, ofertaId),
        (mensagem, incerto) => {
          setErroDaOferta({ ofertaId, mensagem: incerto ? ERRO_SEM_CONFIRMACAO : mensagem });
          if (!incerto) {
            void refreshSaldo(cliente);
          }
        },
      ),
    cancelReserva: (cliente: ClienteDaApi, reservaId: string) =>
      runPedido(
        reservaId,
        () => cliente.cancelReserva(reservaId),
        (mensagem) => {
          setErro(mensagem);
        },
      ),
    clearPassageiro: () => {
      geracao.current += 1;
      ocupado.current = false;
      setPassageiro(null);
      setErro(null);
      setErroDaOferta(null);
      setEmAndamento(null);
    },
  };
}
