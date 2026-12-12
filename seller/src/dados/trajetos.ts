import { findLugar } from './lugares.js';
import type { DuracaoPorMeio, Zona } from './tipos.js';

const MINUTOS_DE_CARRO: Record<Zona, Record<Zona, number>> = {
  centro: { centro: 10, norte: 45, leste: 25, sul: 30 },
  norte: { centro: 45, norte: 15, leste: 40, sul: 70 },
  leste: { centro: 25, norte: 40, leste: 10, sul: 35 },
  sul: { centro: 30, norte: 70, leste: 35, sul: 15 },
};

const FATOR_ONIBUS = 1.5;
const MINUTOS_A_PE_NA_MESMA_ZONA = 25;

export function getDuracaoSemPico(origem: string, destino: string): DuracaoPorMeio | undefined {
  const zonaOrigem = findLugar(origem)?.zona;
  const zonaDestino = findLugar(destino)?.zona;
  if (zonaOrigem === undefined || zonaDestino === undefined) {
    return undefined;
  }
  if (origem === destino) {
    return { carro: 0, onibus: 0, 'a-pe': 0 };
  }
  const carro = MINUTOS_DE_CARRO[zonaOrigem][zonaDestino];
  const duracao: DuracaoPorMeio = { carro, onibus: Math.round(carro * FATOR_ONIBUS) };
  if (zonaOrigem === zonaDestino) {
    duracao['a-pe'] = MINUTOS_A_PE_NA_MESMA_ZONA;
  }
  return duracao;
}
