import { z } from 'zod';
import { isDataExistente } from './dados/calendario.js';
import { MEIOS, TIPOS_DE_ATRACAO, TIPOS_NAO_COBERTOS } from './dados/tipos.js';

const FORMATO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const FORMATO_HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const FORMATO_ID = /^[a-z0-9-]{1,64}$/;
const FORMATO_INTEIRO_POSITIVO = /^[1-9]\d{0,2}$/;

function buildData(nome: string, descricao: string) {
  return z
    .string({ error: `${nome} deve ser uma data AAAA-MM-DD.` })
    .regex(FORMATO_DATA, { error: `${nome} deve ser uma data AAAA-MM-DD.`, abort: true })
    .refine(isDataExistente, { error: `${nome} não é uma data do calendário.` })
    .meta({ format: 'date', description: descricao });
}

const tipo = z
  .enum(TIPOS_DE_ATRACAO, { error: `tipo deve ser um de: ${TIPOS_DE_ATRACAO.join(', ')}.` })
  .describe('Tipo de atração.');

function hasValor(valor: unknown): boolean {
  return valor !== undefined;
}

export const esquemaAgenda = z
  .strictObject({
    data: buildData('data', 'Um dia da cobertura.').optional(),
    de: buildData('de', 'Início do intervalo, junto com ate.').optional(),
    ate: buildData('ate', 'Fim do intervalo, junto com de.').optional(),
    tipo: tipo.optional(),
  })
  .superRefine((consulta, contexto) => {
    const temData = hasValor(consulta.data);
    const temDe = hasValor(consulta.de);
    const temAte = hasValor(consulta.ate);
    if (temData ? temDe || temAte : !(temDe && temAte)) {
      contexto.addIssue({ code: 'custom', message: 'Informe data ou o intervalo de e ate.' });
    }
  })
  .meta({
    oneOf: [
      { required: ['data'], not: { anyOf: [{ required: ['de'] }, { required: ['ate'] }] } },
      { required: ['de', 'ate'], not: { required: ['data'] } },
    ],
  });

export const esquemaBilheteria = z
  .strictObject({
    atracao: z
      .string({ error: 'atracao deve ser o id de uma atração.' })
      .regex(FORMATO_ID, { error: 'atracao deve ser o id de uma atração.' })
      .describe('Id de uma atração (ver lugares no catálogo).')
      .optional(),
    tipo: tipo.optional(),
    pessoas: z
      .string({ error: 'pessoas deve ser um inteiro de 1 a 999.' })
      .regex(FORMATO_INTEIRO_POSITIVO, { error: 'pessoas deve ser um inteiro de 1 a 999.' })
      .describe('Tamanho do grupo; só vêm sessões com vagas para todos.')
      .transform(Number)
      .optional(),
  })
  .superRefine((consulta, contexto) => {
    if (hasValor(consulta.atracao) === hasValor(consulta.tipo)) {
      contexto.addIssue({ code: 'custom', message: 'Informe atracao ou tipo, não os dois.' });
    }
  })
  .meta({
    oneOf: [
      { required: ['atracao'], not: { required: ['tipo'] } },
      { required: ['tipo'], not: { required: ['atracao'] } },
    ],
  });

export const esquemaMobilidade = z.strictObject({
  origem: z
    .string({ error: 'origem é obrigatória.' })
    .regex(FORMATO_ID, { error: 'origem deve ser o id de um lugar.' })
    .describe('Id do lugar de saída: atração ou ponto de partida.'),
  destino: z
    .string({ error: 'destino é obrigatório.' })
    .regex(FORMATO_ID, { error: 'destino deve ser o id de um lugar.' })
    .describe('Id do lugar de chegada: atração ou ponto de partida.'),
  saida: z
    .string({ error: 'saida deve ser um horário HH:MM.' })
    .regex(FORMATO_HORARIO, { error: 'saida deve ser um horário HH:MM.' })
    .describe('Horário de saída, no fuso America/Sao_Paulo.'),
  meio: z
    .enum(MEIOS, { error: `meio deve ser um de: ${MEIOS.join(', ')}.` })
    .describe('Meio de transporte; sem ele, vêm todos os disponíveis.')
    .optional(),
});

export type Esquema = typeof esquemaAgenda | typeof esquemaBilheteria | typeof esquemaMobilidade;

export function toJsonSchema(esquema: Esquema) {
  return z.toJSONSchema(esquema, { io: 'input' });
}

export type LeituraDaQuery =
  { ok: true; query: Record<string, string> } | { ok: false; mensagem: string };

export function readQuery(queries: Record<string, string[]>): LeituraDaQuery {
  const repetidos = Object.entries(queries)
    .filter(([, valores]) => valores.length > 1)
    .map(([nome]) => nome);
  if (repetidos.length > 0) {
    return { ok: false, mensagem: `Parâmetro repetido: ${repetidos.join(', ')}.` };
  }
  const query = Object.fromEntries(
    Object.entries(queries).map(([nome, valores]) => [nome, valores[0] ?? '']),
  );
  return { ok: true, query };
}

export type TipoNaoCoberto = (typeof TIPOS_NAO_COBERTOS)[number];

export function isTipoNaoCoberto(tipo: string | undefined): tipo is TipoNaoCoberto {
  return TIPOS_NAO_COBERTOS.some((naoCoberto) => naoCoberto === tipo);
}

export function formatIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) =>
      issue.code === 'unrecognized_keys'
        ? `Parâmetro desconhecido: ${issue.keys.join(', ')}.`
        : issue.message,
    )
    .join(' ');
}
