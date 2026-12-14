import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type {
  GetCommandOutput,
  PutCommandOutput,
  QueryCommand,
  QueryCommandOutput,
  TransactWriteCommand,
  TransactWriteCommandOutput,
  UpdateCommand,
  UpdateCommandOutput,
} from '@aws-sdk/lib-dynamodb';
import { NOME_DA_TABELA } from './config.js';
import { TETO_MAXIMO } from './teto.js';

export const DIAS_DE_RETENCAO = 90;
export const SEGUNDOS_DE_RETENCAO = DIAS_DE_RETENCAO * 86_400;
export const USUARIO_LOCAL = 'local';

const SEGUNDOS_POR_DIA = 86_400;
export const ID_DA_TAREFA = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const USUARIO = /^[\w@.+-]{1,128}$/;
const NOME_DE_ERRO = /^\w{1,64}$/;
const NUMERO_FORA_DA_FAIXA = 'outside SAFE_INTEGER bounds';
const MENSAGEM_DE_INCONSISTENCIA =
  'A tarefa está inconsistente: os dados gravados não formam um orçamento válido. Nenhuma compra será feita nela.';

const MENSAGENS_DE_FALHA: Record<string, string> = {
  ResourceNotFoundException:
    'A tabela do orçamento não foi encontrada: confira se o deploy do infra foi feito.',
  AccessDeniedException: 'Sem permissão para acessar a tabela do orçamento.',
  ExpiredTokenException: 'A sessão AWS expirou: entre de novo com o SSO.',
  CredentialsProviderError: 'Sem credenciais AWS: entre com o SSO e ative o perfil.',
};

export interface ClienteDynamo {
  send(comando: PutCommand): Promise<PutCommandOutput>;
  send(comando: GetCommand): Promise<GetCommandOutput>;
  send(comando: UpdateCommand): Promise<UpdateCommandOutput>;
  send(comando: QueryCommand): Promise<QueryCommandOutput>;
  send(comando: TransactWriteCommand): Promise<TransactWriteCommandOutput>;
}

export interface Tarefa {
  id: string;
  usuarioId: string;
  teto: bigint;
  disponivel: bigint;
  reservado: bigint;
  gastoConfirmado: bigint;
  criadaEm: string;
}

export type MotivoDaTarefa =
  'tarefa_inexistente' | 'tarefa_inconsistente' | 'dados_invalidos' | 'falha_de_acesso';

export type ResultadoTarefa =
  { ok: true; tarefa: Tarefa } | { ok: false; motivo: MotivoDaTarefa; erro: string };

export interface NovaTarefa {
  teto: bigint;
  usuarioId: string;
  agora?: Date;
}

export function buildChaveDaTarefa(id: string): { pk: string; sk: string } {
  return { pk: `TAREFA#${id}`, sk: 'TAREFA' };
}

export function getMensagemDeFalhaDoDynamo(erro: unknown): string {
  const nome = erro instanceof Error && NOME_DE_ERRO.test(erro.name) ? erro.name : 'desconhecida';
  return MENSAGENS_DE_FALHA[nome] ?? `Falha ao acessar a tabela do orçamento (${nome}).`;
}

function falhar(motivo: MotivoDaTarefa, erro: string): ResultadoTarefa {
  return { ok: false, motivo, erro };
}

function readUnidades(valor: unknown): bigint | undefined {
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0
    ? BigInt(valor)
    : undefined;
}

export function readTarefa(id: string, item: Record<string, unknown>): ResultadoTarefa {
  const teto = readUnidades(item.teto);
  const disponivel = readUnidades(item.disponivel);
  const reservado = readUnidades(item.reservado);
  const gastoConfirmado = readUnidades(item.gastoConfirmado);
  const { usuarioId, criadaEm } = item;
  if (
    teto === undefined ||
    disponivel === undefined ||
    reservado === undefined ||
    gastoConfirmado === undefined ||
    typeof usuarioId !== 'string' ||
    typeof criadaEm !== 'string' ||
    teto > TETO_MAXIMO ||
    disponivel + reservado + gastoConfirmado !== teto
  ) {
    return falhar('tarefa_inconsistente', MENSAGEM_DE_INCONSISTENCIA);
  }
  return {
    ok: true,
    tarefa: { id, usuarioId, teto, disponivel, reservado, gastoConfirmado, criadaEm },
  };
}

export async function createTarefa(
  dynamo: ClienteDynamo,
  { teto, usuarioId, agora = new Date() }: NovaTarefa,
): Promise<ResultadoTarefa> {
  if (teto < 0n || teto > TETO_MAXIMO) {
    return falhar('dados_invalidos', 'O teto precisa estar entre 0 e 1,00 USDC (ADR 0001).');
  }
  if (!USUARIO.test(usuarioId)) {
    return falhar('dados_invalidos', 'Identificador de usuário inválido.');
  }
  if (Number.isNaN(agora.getTime())) {
    return falhar('dados_invalidos', 'Data de criação inválida.');
  }
  const id = randomUUID();
  const criadaEm = agora.toISOString();
  const unidades = Number(teto);
  try {
    await dynamo.send(
      new PutCommand({
        TableName: NOME_DA_TABELA,
        Item: {
          ...buildChaveDaTarefa(id),
          usuarioId,
          teto: unidades,
          disponivel: unidades,
          reservado: 0,
          gastoConfirmado: 0,
          criadaEm,
          expiraEm: Math.floor(agora.getTime() / 1000) + DIAS_DE_RETENCAO * SEGUNDOS_POR_DIA,
        },
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
  } catch (erro) {
    return falhar('falha_de_acesso', getMensagemDeFalhaDoDynamo(erro));
  }
  return {
    ok: true,
    tarefa: { id, usuarioId, teto, disponivel: teto, reservado: 0n, gastoConfirmado: 0n, criadaEm },
  };
}

export async function getTarefa(dynamo: ClienteDynamo, id: string): Promise<ResultadoTarefa> {
  if (!ID_DA_TAREFA.test(id)) {
    return falhar('tarefa_inexistente', 'Tarefa inexistente.');
  }
  let resposta: GetCommandOutput;
  try {
    resposta = await dynamo.send(
      new GetCommand({
        TableName: NOME_DA_TABELA,
        Key: buildChaveDaTarefa(id),
        ConsistentRead: true,
      }),
    );
  } catch (erro) {
    if (erro instanceof Error && erro.message.includes(NUMERO_FORA_DA_FAIXA)) {
      return falhar('tarefa_inconsistente', MENSAGEM_DE_INCONSISTENCIA);
    }
    return falhar('falha_de_acesso', getMensagemDeFalhaDoDynamo(erro));
  }
  if (resposta.Item === undefined) {
    return falhar('tarefa_inexistente', 'Tarefa inexistente.');
  }
  return readTarefa(id, resposta.Item);
}
