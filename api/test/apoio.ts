import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';
import { NOME_DA_TABELA } from 'buyer/src/config.js';
import type { ClienteDynamo } from 'buyer/src/tarefa.js';
import { createInvocador } from '../src/agente.js';
import { createApp } from '../src/app.js';
import type { Dependencias } from '../src/app.js';
import { createVerificador } from '../src/token.js';
import type { VerificadorDeToken } from '../src/token.js';

export const USER_POOL_ID = 'us-east-1_Exemplo12';
export const CLIENT_ID = 'cliente1exemplo';
export const EMISSOR = `https://cognito-idp.us-east-1.amazonaws.com/${USER_POOL_ID}`;
export const USUARIO = '11111111-2222-4333-8444-555555555555';
export const OUTRO_USUARIO = '66666666-7777-4888-9999-aaaaaaaaaaaa';
export const TAREFA = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
export const TAREFA_DE_OUTRO = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
export const TAREFA_INEXISTENTE = '0b6f2c8e-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
export const KID = 'chave-de-teste';

const chaves = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outrasChaves = generateKeyPairSync('rsa', { modulusLength: 2048 });

export const JWKS = {
  keys: [{ ...chaves.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
};

function encode(valor: unknown): string {
  return Buffer.from(JSON.stringify(valor)).toString('base64url');
}

function getAgoraEmSegundos(): number {
  return Math.floor(Date.now() / 1000);
}

export interface OpcoesDoToken {
  conteudo?: Record<string, unknown>;
  cabecalho?: Record<string, unknown>;
  chave?: KeyObject;
}

export function createToken({
  conteudo = {},
  cabecalho = {},
  chave = chaves.privateKey,
}: OpcoesDoToken = {}): string {
  const agora = getAgoraEmSegundos();
  const inicio = `${encode({ alg: 'RS256', kid: KID, ...cabecalho })}.${encode({
    sub: USUARIO,
    iss: EMISSOR,
    client_id: CLIENT_ID,
    token_use: 'access',
    scope: 'openid',
    iat: agora,
    exp: agora + 3600,
    ...conteudo,
  })}`;
  return `${inicio}.${sign('RSA-SHA256', Buffer.from(inicio), chave).toString('base64url')}`;
}

export function createTokenAdulterado(): string {
  const [cabecalho = '', , assinatura = ''] = createToken().split('.');
  const conteudo = createToken({ conteudo: { sub: OUTRO_USUARIO } }).split('.')[1] ?? '';
  return `${cabecalho}.${conteudo}.${assinatura}`;
}

export const AUTORIZACOES_RECUSADAS: [string, () => string | undefined][] = [
  ['ausente', () => undefined],
  ['vazia', () => ''],
  ['malformada', () => 'Bearer nao-e-um-jwt'],
  ['com três partes que não são JSON', () => 'Bearer abc.def.ghi'],
  ['de outro esquema', () => `Basic ${createToken()}`],
  ['sem esquema', () => createToken()],
  ['com dois tokens', () => `Bearer ${createToken()}, Bearer ${createToken()}`],
  ['vencida', () => `Bearer ${createToken({ conteudo: { exp: getAgoraEmSegundos() - 60 } })}`],
  ['sem validade', () => `Bearer ${createToken({ conteudo: { exp: undefined } })}`],
  ['assinada por outra chave', () => `Bearer ${createToken({ chave: outrasChaves.privateKey })}`],
  ['com conteúdo trocado', () => `Bearer ${createTokenAdulterado()}`],
  ['com chave desconhecida', () => `Bearer ${createToken({ cabecalho: { kid: 'outra' } })}`],
  ['com algoritmo none', () => `Bearer ${createToken({ cabecalho: { alg: 'none' } })}`],
  ['com algoritmo HS256', () => `Bearer ${createToken({ cabecalho: { alg: 'HS256' } })}`],
  [
    'de outro emissor',
    () =>
      `Bearer ${createToken({
        conteudo: { iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_OutroPool' },
      })}`,
  ],
  ['de outro client', () => `Bearer ${createToken({ conteudo: { client_id: 'outroclient' } })}`],
  [
    'com id token',
    () =>
      `Bearer ${createToken({
        conteudo: { token_use: 'id', aud: CLIENT_ID, client_id: undefined },
      })}`,
  ],
  ['sem sub', () => `Bearer ${createToken({ conteudo: { sub: undefined } })}`],
];

export interface JwksFalso {
  cache: SimpleJwksCache;
  pedidos: string[];
}

export function createJwksFalso(responder: () => unknown = () => JWKS): JwksFalso {
  const pedidos: string[] = [];
  const cache = new SimpleJwksCache({
    fetcher: {
      fetch: (uri) => {
        pedidos.push(uri);
        return Promise.resolve().then(() => {
          const bytes = new TextEncoder().encode(JSON.stringify(responder()));
          return bytes.buffer;
        });
      },
    },
  });
  return { cache, pedidos };
}

export function createVerificadorFalso(jwks: JwksFalso = createJwksFalso()): VerificadorDeToken {
  return createVerificador({
    userPoolId: USER_POOL_ID,
    clientId: CLIENT_ID,
    jwksCache: jwks.cache,
  });
}

type Item = Record<string, unknown>;

export interface ComandoRegistrado {
  tipo: string;
  entrada: Record<string, unknown>;
}

export interface DynamoFalso {
  itens: Item[];
  comandos: ComandoRegistrado[];
  falhas: Partial<Record<'Put' | 'Get' | 'Query', Error>>;
  cliente: ClienteDynamo;
}

export function buildItemDaTarefa(id: string, usuarioId: string, extra: Item = {}): Item {
  return {
    pk: `TAREFA#${id}`,
    sk: 'TAREFA',
    usuarioId,
    teto: 50_000,
    disponivel: 20_000,
    reservado: 0,
    gastoConfirmado: 30_000,
    criadaEm: '2026-12-14T16:00:00.000Z',
    ...extra,
  };
}

export function buildItemDaReserva(extra: Item = {}): Item {
  return {
    pk: `TAREFA#${TAREFA}`,
    sk: 'RESERVA#9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    rota: 'bilheteria',
    valor: 30_000,
    estado: 'confirmada',
    criadaEm: '2026-12-14T16:05:00.000Z',
    hash: `0x${'cd'.repeat(32)}`,
    ...extra,
  };
}

export const OFERTA = '1c9d4d5e-3b7d-4bad-9bdd-2b0d7b3dcb6d';
export const AGORA = new Date('2026-12-14T16:00:00.000Z');

export function buildItemDaOferta(extra: Item = {}): Item {
  return {
    pk: `TAREFA#${TAREFA}`,
    sk: `OFERTA#${OFERTA}`,
    atracao: 'barco-baia',
    nome: 'Passeio de barco pela baía',
    data: '2026-12-14',
    horario: '16:00',
    pessoas: 4,
    vagas: 8,
    precoPorPessoaCentavos: 13_200,
    ...extra,
  };
}

function checkCondicao(entrada: Record<string, unknown>, atual: Item | undefined): boolean {
  const valores = (entrada.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
  switch (entrada.ConditionExpression) {
    case undefined:
      return true;
    case 'attribute_not_exists(pk)':
      return atual === undefined;
    case 'versao = :versao':
      return atual?.versao === valores[':versao'];
    default:
      throw new Error('Condição desconhecida no DynamoDB falso.');
  }
}

export function createDynamoFalso(): DynamoFalso {
  const falso: DynamoFalso = {
    itens: [
      buildItemDaTarefa(TAREFA, USUARIO),
      buildItemDaReserva(),
      buildItemDaOferta(),
      buildItemDaTarefa(TAREFA_DE_OUTRO, OUTRO_USUARIO),
    ],
    comandos: [],
    falhas: {},
    cliente: {
      send(comando: { constructor: { name: string }; input: Record<string, unknown> }) {
        const tipo = comando.constructor.name.replace(/Command$/, '');
        const entrada = comando.input;
        falso.comandos.push({ tipo, entrada });
        const falha = falso.falhas[tipo as 'Get'];
        if (falha !== undefined) {
          return Promise.reject(falha);
        }
        if (entrada.TableName !== NOME_DA_TABELA) {
          return Promise.reject(new Error('Tabela errada.'));
        }
        if (tipo === 'Put') {
          const novo = entrada.Item as Item;
          const indice = falso.itens.findIndex(({ pk, sk }) => pk === novo.pk && sk === novo.sk);
          if (!checkCondicao(entrada, falso.itens[indice])) {
            const conflito = new Error('Condição não atendida.');
            conflito.name = 'ConditionalCheckFailedException';
            return Promise.reject(conflito);
          }
          if (indice === -1) {
            falso.itens.push(novo);
          } else {
            falso.itens[indice] = novo;
          }
          return Promise.resolve({});
        }
        if (tipo === 'Get') {
          const { pk, sk } = entrada.Key as { pk: string; sk: string };
          return Promise.resolve({
            Item: falso.itens.find((item) => item.pk === pk && item.sk === sk),
          });
        }
        if (tipo === 'Query') {
          const valores = entrada.ExpressionAttributeValues as Record<string, string>;
          return Promise.resolve({
            Items: falso.itens.filter(
              (item) =>
                item.pk === valores[':pk'] && String(item.sk).startsWith(valores[':reserva'] ?? ''),
            ),
          });
        }
        return Promise.reject(new Error(`Comando inesperado: ${tipo}`));
      },
    } as unknown as ClienteDynamo,
  };
  return falso;
}

export interface ExemploDoAgente {
  nome: string;
  pedido: { sessao: string; corpo: { tarefaId: string; pergunta: string } };
  resposta: { status: number; eventos?: unknown[]; corpo?: unknown };
}

export const EXEMPLOS_DO_AGENTE = (
  JSON.parse(readFileSync(new URL('../../contrato/agente.json', import.meta.url), 'utf8')) as {
    exemplos: ExemploDoAgente[];
  }
).exemplos;

export function getEventos(nome: string): unknown[] {
  const exemplo = EXEMPLOS_DO_AGENTE.find((item) => item.nome === nome);
  if (exemplo?.resposta.eventos === undefined) {
    throw new Error(`Exemplo inexistente: ${nome}`);
  }
  return exemplo.resposta.eventos;
}

export function buildFluxo(eventos: unknown[]): string {
  return eventos.map((evento) => `data: ${JSON.stringify(evento)}\n\n`).join('');
}

export interface AgenteFalso {
  pedidos: { url: string; opcoes: RequestInit }[];
  responder: () => Promise<Response>;
  buscar: typeof fetch;
}

export function createAgenteFalso(
  eventos: unknown[] = getEventos('turno_com_compra'),
): AgenteFalso {
  const falso: AgenteFalso = {
    pedidos: [],
    responder: () =>
      Promise.resolve(
        new Response(buildFluxo(eventos), {
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        }),
      ),
    buscar: (url, opcoes = {}) => {
      falso.pedidos.push({ url: url as string, opcoes });
      return falso.responder();
    },
  };
  return falso;
}

export interface Cenario {
  agente: AgenteFalso;
  app: ReturnType<typeof createApp>;
  dynamo: DynamoFalso;
  linhas: string[];
}

export function createCenario(
  extra: Partial<Dependencias> = {},
  agente: AgenteFalso = createAgenteFalso(),
): Cenario {
  const dynamo = createDynamoFalso();
  const linhas: string[] = [];
  const app = createApp({
    verificar: createVerificadorFalso(),
    dynamo: dynamo.cliente,
    invocar: createInvocador({ url: 'http://127.0.0.1:8080', buscar: agente.buscar }),
    escreverLog: (linha) => linhas.push(linha),
    agora: () => AGORA,
    ...extra,
  });
  return { app, dynamo, linhas, agente };
}

export function buildCabecalhos(
  autorizacao: string | undefined = `Bearer ${createToken()}`,
): Record<string, string> {
  return { Authorization: autorizacao };
}

export function buildPost(corpo: unknown, cabecalhos = buildCabecalhos()): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...cabecalhos },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  };
}
