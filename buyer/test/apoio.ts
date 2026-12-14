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
}

export interface OrcamentoFalso {
  dynamo: ClienteDynamo;
  tarefaId: string;
  itens: Map<string, ItemDoOrcamento>;
  comandos: { tipo: string; entrada: unknown }[];
  falhas: Partial<Record<'Get' | 'TransactWrite' | 'Update', Error>>;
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

function isCondicaoAtendida(
  atualizacao: AtualizacaoFalsa,
  item: ItemDoOrcamento | undefined,
): boolean {
  const v = atualizacao.ExpressionAttributeValues;
  const regras: [string, () => boolean][] = [
    ['attribute_exists(pk)', () => item !== undefined],
    ['attribute_not_exists(pk)', () => item === undefined],
    ['attribute_not_exists(nonce)', () => item?.nonce === undefined],
    ['estado = :pendente', () => item?.estado === v[':pendente']],
    ['valor = :valor', () => item?.valor === v[':valor']],
    ['disponivel >= :valor', () => (item?.disponivel as number) >= (v[':valor'] as number)],
    ['reservado >= :valor', () => (item?.reservado as number) >= (v[':valor'] as number)],
  ];
  const clausulas = atualizacao.ConditionExpression.split(' AND ');
  return clausulas.every((clausula) => {
    const regra = regras.find(([texto]) => texto === clausula);
    if (regra === undefined) {
      throw new Error(`Condição desconhecida no falso: ${clausula}`);
    }
    return regra[1]();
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
      item[alvo] = (item[base] as number) + delta;
    } else {
      item[alvo] = v[expressao];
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
  const falso: OrcamentoFalso = {
    tarefaId: TAREFA_FALSA,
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
