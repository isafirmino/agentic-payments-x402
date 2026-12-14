import { generateKeyPairSync } from 'node:crypto';
import type {
  GetPublicKeyCommand,
  GetPublicKeyCommandOutput,
  SignCommand,
} from '@aws-sdk/client-kms';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, getAddress, keccak256 } from 'viem';
import { publicKeyToAddress } from 'viem/accounts';
import type { ClienteKms } from '../src/kms.js';
import type { ClienteKmsAssinatura } from '../src/signer.js';
import type { ConsultaBlockchain, PedidoDeHash } from '../src/blockchain.js';
import type { ClienteDynamo } from '../src/tarefa.js';

export const KEY_ID = '1234abcd-12ab-34cd-56ef-1234567890ab';
export const KEY_ARN = `arn:aws:kms:us-east-1:123456789012:key/${KEY_ID}`;

export function createChavePublicaSpki(): Uint8Array {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return new Uint8Array(publicKey.export({ type: 'spki', format: 'der' }));
}

export function deriveEndereco(spki: Uint8Array): `0x${string}` {
  const coordenadas = spki.slice(spki.length - 64);
  return getAddress(`0x${keccak256(coordenadas).slice(-40)}`);
}

export interface KmsFalso extends ClienteKms {
  readonly endereco: `0x${string}`;
  readonly pedidos: GetPublicKeyCommand[];
  resposta: Partial<GetPublicKeyCommandOutput>;
  falha: Error | undefined;
}

export function createKmsFalso(spki: Uint8Array = createChavePublicaSpki()): KmsFalso {
  const pedidos: GetPublicKeyCommand[] = [];
  const kms: KmsFalso = {
    endereco: deriveEndereco(spki),
    pedidos,
    resposta: {
      KeyId: KEY_ARN,
      KeySpec: 'ECC_SECG_P256K1',
      KeyUsage: 'SIGN_VERIFY',
      PublicKey: spki,
    },
    falha: undefined,
    send(comando) {
      pedidos.push(comando);
      return kms.falha === undefined
        ? Promise.resolve({ $metadata: {}, ...kms.resposta })
        : Promise.reject(kms.falha);
    },
  };
  return kms;
}

export interface KmsAssinaturaFalso extends ClienteKmsAssinatura {
  readonly endereco: `0x${string}`;
  readonly pedidos: SignCommand[];
  forcarSAlto: boolean;
  semAssinatura: boolean;
  chaveTrocada: boolean;
  falha: Error | undefined;
}

export function createKmsAssinaturaFalso(
  chave: Uint8Array = secp256k1.utils.randomPrivateKey(),
): KmsAssinaturaFalso {
  const outraChave = secp256k1.utils.randomPrivateKey();
  const pedidos: SignCommand[] = [];
  const kms: KmsAssinaturaFalso = {
    endereco: publicKeyToAddress(bytesToHex(secp256k1.getPublicKey(chave, false))),
    pedidos,
    forcarSAlto: false,
    semAssinatura: false,
    chaveTrocada: false,
    falha: undefined,
    send(comando) {
      pedidos.push(comando);
      if (kms.falha !== undefined) {
        return Promise.reject(kms.falha);
      }
      if (kms.semAssinatura) {
        return Promise.resolve({ $metadata: {} });
      }
      const digest = comando.input.Message ?? new Uint8Array();
      const assinatura = secp256k1.sign(digest, kms.chaveTrocada ? outraChave : chave, {
        lowS: true,
        prehash: false,
      });
      const final = kms.forcarSAlto
        ? new secp256k1.Signature(assinatura.r, secp256k1.CURVE.n - assinatura.s)
        : assinatura;
      return Promise.resolve({ $metadata: {}, Signature: final.toDERRawBytes() });
    },
  };
  return kms;
}

type ItemDoOrcamento = Record<string, unknown>;

interface AtualizacaoFalsa {
  Key: { pk: string; sk: string };
  UpdateExpression: string;
  ConditionExpression: string;
  ExpressionAttributeValues: Record<string, unknown>;
  ExpressionAttributeNames?: Record<string, string>;
}

export interface BlockchainFalsa extends ConsultaBlockchain {
  usadas: Map<string, `0x${string}` | undefined>;
  falhaDoEstado: string | undefined;
  falhaDoHash: string | undefined;
  instanteDaRede: number;
  consultas: string[];
  pedidosDeHash: PedidoDeHash[];
}

export function createBlockchainFalsa(): BlockchainFalsa {
  const falsa: BlockchainFalsa = {
    usadas: new Map(),
    falhaDoEstado: undefined,
    falhaDoHash: undefined,
    instanteDaRede: Number.MAX_SAFE_INTEGER,
    consultas: [],
    pedidosDeHash: [],
    getUsoAposVencimento(_carteira, nonce, liberavelApos) {
      falsa.consultas.push(nonce);
      if (falsa.falhaDoEstado !== undefined) {
        return Promise.resolve({ ok: false, erro: falsa.falhaDoEstado, indisponivel: true });
      }
      if (falsa.instanteDaRede <= liberavelApos) {
        return Promise.resolve({ ok: true, valor: 'no_prazo' });
      }
      return Promise.resolve({ ok: true, valor: falsa.usadas.has(nonce) ? 'usada' : 'nao_usada' });
    },
    isAutorizacaoUsada(_carteira, nonce) {
      falsa.consultas.push(nonce);
      return Promise.resolve(
        falsa.falhaDoEstado === undefined
          ? { ok: true, valor: falsa.usadas.has(nonce) }
          : { ok: false, erro: falsa.falhaDoEstado, indisponivel: true },
      );
    },
    getHashDaAutorizacao(pedido) {
      falsa.pedidosDeHash.push(pedido);
      return Promise.resolve(
        falsa.falhaDoHash === undefined
          ? { ok: true, valor: falsa.usadas.get(pedido.nonce) }
          : { ok: false, erro: falsa.falhaDoHash, indisponivel: true },
      );
    },
  };
  return falsa;
}

export interface OrcamentoFalso {
  dynamo: ClienteDynamo;
  tarefaId: string;
  consulta: ConsultaBlockchain;
  blockchain: BlockchainFalsa;
  itens: Map<string, ItemDoOrcamento>;
  comandos: { tipo: string; entrada: unknown }[];
  falhas: Partial<Record<'Get' | 'TransactWrite' | 'Update' | 'Query', Error>>;
  conflitos: number;
  antesDaTransacao: (() => void) | undefined;
  getTarefa(): ItemDoOrcamento;
  listReservas(): ItemDoOrcamento[];
}

export function createErroAws(nome: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(nome), { name: nome }, extra);
}

function createCancelamento(codigos: string[]): Error {
  return createErroAws('TransactionCanceledException', {
    CancellationReasons: codigos.map((Code) => ({ Code })),
  });
}

export const TAREFA_FALSA = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

function getNome(atualizacao: AtualizacaoFalsa, nome: string): string {
  return atualizacao.ExpressionAttributeNames?.[nome] ?? nome;
}

function isCondicaoAtendida(
  atualizacao: AtualizacaoFalsa,
  item: ItemDoOrcamento | undefined,
): boolean {
  const v = atualizacao.ExpressionAttributeValues;
  return atualizacao.ConditionExpression.split(' AND ').every((clausula) => {
    const existe = /^attribute_(not_)?exists\(([#\w]+)\)$/.exec(clausula);
    if (existe) {
      const presente = item?.[getNome(atualizacao, existe[2] ?? '')] !== undefined;
      return existe[1] === undefined ? presente : !presente;
    }
    const dentro = /^([#\w]+) IN \((.+)\)$/.exec(clausula);
    if (dentro) {
      const atual = item?.[getNome(atualizacao, dentro[1] ?? '')];
      return (dentro[2] ?? '').split(', ').some((chave) => v[chave] === atual);
    }
    const comparacao = /^([#\w]+) (=|<|>=) (:\w+)$/.exec(clausula);
    if (comparacao) {
      const [, nome = '', operador, chave = ''] = comparacao;
      const atual = item?.[getNome(atualizacao, nome)] as number | string | undefined;
      const esperado = v[chave] as number | string;
      if (atual === undefined) {
        return false;
      }
      return operador === '='
        ? atual === esperado
        : operador === '<'
          ? atual < esperado
          : atual >= esperado;
    }
    throw new Error(`Condição desconhecida no falso: ${clausula}`);
  });
}

function applyAtualizacao(atualizacao: AtualizacaoFalsa, item: ItemDoOrcamento): void {
  const v = atualizacao.ExpressionAttributeValues;
  const atribuicoes = atualizacao.UpdateExpression.replace(/^SET /, '').split(', ');
  for (const atribuicao of atribuicoes) {
    const [alvo = '', expressao = ''] = atribuicao.split(' = ');
    const soma = /^(\w+) ([+-]) (:\w+)$/.exec(expressao);
    if (soma) {
      const [, base = '', sinal, chave = ''] = soma;
      const delta = (v[chave] as number) * (sinal === '-' ? -1 : 1);
      item[getNome(atualizacao, alvo)] = (item[base] as number) + delta;
    } else {
      item[getNome(atualizacao, alvo)] = v[expressao];
    }
  }
}

export function createOrcamentoFalso(teto = 50_000): OrcamentoFalso {
  const itens = new Map<string, ItemDoOrcamento>();
  const chave = (k: { pk: string; sk: string }) => `${k.pk}|${k.sk}`;
  const chaveDaTarefa = { pk: `TAREFA#${TAREFA_FALSA}`, sk: 'TAREFA' };
  itens.set(chave(chaveDaTarefa), {
    ...chaveDaTarefa,
    usuarioId: 'local',
    teto,
    disponivel: teto,
    reservado: 0,
    gastoConfirmado: 0,
    criadaEm: '2026-12-14T12:00:00.000Z',
  });
  const blockchain = createBlockchainFalsa();
  const falso: OrcamentoFalso = {
    tarefaId: TAREFA_FALSA,
    consulta: blockchain,
    blockchain,
    itens,
    comandos: [],
    falhas: {},
    conflitos: 0,
    antesDaTransacao: undefined,
    getTarefa: () => itens.get(chave(chaveDaTarefa)) ?? {},
    listReservas: () =>
      [...itens.values()].filter((item) => String(item.sk).startsWith('RESERVA#')),
    dynamo: {
      send(comando: { constructor: { name: string }; input: unknown }) {
        const tipo = comando.constructor.name.replace(/Command$/, '');
        falso.comandos.push({ tipo, entrada: comando.input });
        const falha = falso.falhas[tipo as 'Get'];
        if (falha !== undefined) {
          return Promise.reject(falha);
        }
        if (tipo === 'Get') {
          const { Key } = comando.input as { Key: { pk: string; sk: string } };
          const item = itens.get(chave(Key));
          return Promise.resolve({ Item: item === undefined ? undefined : { ...item } });
        }
        if (tipo === 'Query') {
          const { ExpressionAttributeValues: v } = comando.input as {
            ExpressionAttributeValues: Record<string, string>;
          };
          const prefixo = v[':reserva'] ?? '';
          return Promise.resolve({
            Items: [...itens.values()]
              .filter((item) => item.pk === v[':pk'] && String(item.sk).startsWith(prefixo))
              .map((item) => ({ ...item })),
          });
        }
        if (tipo === 'Update') {
          const atualizacao = comando.input as AtualizacaoFalsa;
          const item = itens.get(chave(atualizacao.Key));
          if (item === undefined || !isCondicaoAtendida(atualizacao, item)) {
            return Promise.reject(createErroAws('ConditionalCheckFailedException'));
          }
          applyAtualizacao(atualizacao, item);
          return Promise.resolve({});
        }
        if (tipo === 'TransactWrite') {
          const atualizacoes = (
            comando.input as { TransactItems: { Update: AtualizacaoFalsa }[] }
          ).TransactItems.map((t) => t.Update);
          falso.antesDaTransacao?.();
          falso.antesDaTransacao = undefined;
          if (falso.conflitos > 0) {
            falso.conflitos -= 1;
            return Promise.reject(
              createCancelamento(
                atualizacoes.map((_, i) => (i === 0 ? 'TransactionConflict' : 'None')),
              ),
            );
          }
          const codigos = atualizacoes.map((a) =>
            isCondicaoAtendida(a, itens.get(chave(a.Key))) ? 'None' : 'ConditionalCheckFailed',
          );
          if (codigos.some((codigo) => codigo !== 'None')) {
            return Promise.reject(createCancelamento(codigos));
          }
          for (const atualizacao of atualizacoes) {
            const existente = itens.get(chave(atualizacao.Key));
            const item = existente ?? { ...atualizacao.Key };
            applyAtualizacao(atualizacao, item);
            itens.set(chave(atualizacao.Key), item);
          }
          return Promise.resolve({});
        }
        return Promise.reject(createErroAws('ValidationException'));
      },
    } as unknown as ClienteDynamo,
  };
  return falso;
}
