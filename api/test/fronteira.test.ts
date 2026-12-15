import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC_DA_API = new URL('../src/', import.meta.url);
const SRC_DO_BUYER = new URL('../../buyer/src/', import.meta.url);

function listImportacoes(arquivo: URL): string[] {
  const texto = readFileSync(arquivo, 'utf8');
  return ts.preProcessFile(texto, true, true).importedFiles.map(({ fileName }) => fileName);
}

function collectImportacoes(entradas: URL[]): { arquivos: Set<string>; pacotes: Set<string> } {
  const arquivos = new Set<string>();
  const pacotes = new Set<string>();
  const fila = [...entradas];
  for (let arquivo = fila.pop(); arquivo !== undefined; arquivo = fila.pop()) {
    if (arquivos.has(arquivo.href)) {
      continue;
    }
    arquivos.add(arquivo.href);
    for (const nome of listImportacoes(arquivo)) {
      const caminho = nome.replace(/\.js$/, '.ts');
      if (nome.startsWith('.')) {
        fila.push(new URL(caminho, arquivo));
      } else if (nome.startsWith('buyer/src/')) {
        fila.push(new URL(caminho.slice('buyer/src/'.length), SRC_DO_BUYER));
      } else {
        pacotes.add(nome);
      }
    }
  }
  return { arquivos, pacotes };
}

function readVersoesDoSdk(pacote: string): [string, string][] {
  const url = new URL(`../../${pacote}/package.json`, import.meta.url);
  const { dependencies } = JSON.parse(readFileSync(url, 'utf8')) as {
    dependencies: Record<string, string>;
  };
  return Object.entries(dependencies).filter(([nome]) => nome.endsWith('-dynamodb'));
}

describe('fronteira com o buyer', () => {
  it('usa a mesma versão do SDK do DynamoDB que o buyer', () => {
    expect(readVersoesDoSdk('api')).toHaveLength(2);
    expect(readVersoesDoSdk('api')).toEqual(readVersoesDoSdk('buyer'));
  });

  const entradas = readdirSync(fileURLToPath(SRC_DA_API), { recursive: true, encoding: 'utf8' })
    .filter((nome) => nome.endsWith('.ts'))
    .map((nome) => new URL(nome, SRC_DA_API));
  const { arquivos, pacotes } = collectImportacoes(entradas);

  it('inclui a CLI na varredura', () => {
    expect([...arquivos]).toContain(new URL('cli/conversar.ts', SRC_DA_API).href);
  });

  it('a Lambda e o servidor não alcançam a CLI', () => {
    const daApi = collectImportacoes(
      ['lambda.ts', 'server.ts'].map((nome) => new URL(nome, SRC_DA_API)),
    );
    expect([...daApi.arquivos]).toContain(new URL('app.ts', SRC_DA_API).href);
    expect([...daApi.arquivos].filter((arquivo) => arquivo.includes('/src/cli/'))).toEqual([]);
  });

  it('alcança só os módulos do buyer sem KMS', () => {
    const doBuyer = [...arquivos]
      .filter((arquivo) => arquivo.startsWith(SRC_DO_BUYER.href))
      .map((arquivo) => arquivo.slice(SRC_DO_BUYER.href.length));
    expect(doBuyer.sort()).toEqual([
      'config.ts',
      'precos.ts',
      'reserva.ts',
      'tarefa.ts',
      'teto.ts',
    ]);
  });

  it('não alcança KMS, STS nem x402 por nenhum caminho', () => {
    expect([...pacotes].filter((nome) => /kms|sts|x402/i.test(nome))).toEqual([]);
    expect([...pacotes].filter((nome) => nome.startsWith('@aws-sdk/')).sort()).toEqual([
      '@aws-sdk/client-bedrock-agentcore',
      '@aws-sdk/client-dynamodb',
      '@aws-sdk/lib-dynamodb',
    ]);
  });

  it('a varredura encontra o KMS quando ele existe', () => {
    const doServico = collectImportacoes([new URL('servico.ts', SRC_DO_BUYER)]);
    expect([...doServico.pacotes]).toContain('@aws-sdk/client-kms');
  });
});
