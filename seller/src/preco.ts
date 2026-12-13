export const TAXA_DE_SERVICO_PERCENTUAL = 10;

export interface PrecoFinal {
  precoBaseCentavos: number;
  taxaDeServicoCentavos: number;
  ajusteCentavos: number;
  precoFinalCentavos: number;
}

export function calculatePrecoFinal(precoBaseCentavos: number, ajusteCentavos: number): PrecoFinal {
  for (const valor of [precoBaseCentavos, ajusteCentavos]) {
    if (!Number.isSafeInteger(valor) || valor < 0) {
      throw new Error(`Valor em centavos inválido: ${String(valor)}`);
    }
  }
  const taxaDeServicoCentavos = Math.floor(
    (precoBaseCentavos * TAXA_DE_SERVICO_PERCENTUAL + 50) / 100,
  );
  return {
    precoBaseCentavos,
    taxaDeServicoCentavos,
    ajusteCentavos,
    precoFinalCentavos: precoBaseCentavos + taxaDeServicoCentavos + ajusteCentavos,
  };
}
