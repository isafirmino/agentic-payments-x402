import { createInterface } from 'node:readline';

export interface Terminal {
  lerLinha: () => Promise<string | undefined>;
  interrupcao: AbortSignal;
  fechar: () => void;
}

export interface OpcoesDoTerminal {
  entrada: NodeJS.ReadableStream;
  saida: NodeJS.WritableStream;
  sinais: NodeJS.EventEmitter;
  interativo: boolean;
  forcarSaida: () => void;
}

const AVISO_DE_DESCARTE =
  'O que foi digitado durante a espera não foi enviado. Confira o resumo e escreva de novo, se ainda quiser.\n';

export function openTerminal({
  entrada,
  saida,
  sinais,
  interativo,
  forcarSaida,
}: OpcoesDoTerminal): Terminal {
  const leitor = createInterface({ input: entrada, output: saida, prompt: 'Você: ' });
  const controle = new AbortController();
  const fila: string[] = [];
  let descartou = false;
  let fechado = false;
  let entregar: ((linha: string | undefined) => void) | undefined;

  const concluirEspera = (linha: string | undefined): void => {
    entregar?.(linha);
    entregar = undefined;
  };
  const interromper = (): void => {
    if (controle.signal.aborted) {
      forcarSaida();
      return;
    }
    controle.abort();
    concluirEspera(undefined);
  };
  leitor.on('line', (linha) => {
    if (entregar !== undefined) {
      concluirEspera(linha);
    } else if (interativo) {
      descartou = true;
    } else {
      fila.push(linha);
    }
  });
  leitor.on('SIGINT', interromper);
  leitor.on('close', () => {
    fechado = true;
    concluirEspera(undefined);
  });
  sinais.on('SIGINT', interromper);

  return {
    interrupcao: controle.signal,
    lerLinha: () => {
      if (controle.signal.aborted) {
        return Promise.resolve(undefined);
      }
      if (descartou) {
        descartou = false;
        saida.write(AVISO_DE_DESCARTE);
      }
      if (fila.length > 0 || fechado) {
        return Promise.resolve(fila.shift());
      }
      return new Promise((resolve) => {
        entregar = resolve;
        leitor.prompt();
      });
    },
    fechar: () => {
      sinais.off('SIGINT', interromper);
      leitor.close();
    },
  };
}
