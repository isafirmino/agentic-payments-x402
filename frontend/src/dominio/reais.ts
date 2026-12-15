const FORMATO = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatReais(centavos: number): string {
  return FORMATO.format(centavos / 100).replace(/\s/g, ' ');
}

export function formatDia(dataIso: string): string {
  const [ano = '', mes = '', dia = ''] = dataIso.split('-');
  return `${dia}/${mes}/${ano}`;
}

export function formatPessoas(pessoas: number): string {
  return pessoas === 1 ? '1 pessoa' : `${String(pessoas)} pessoas`;
}
