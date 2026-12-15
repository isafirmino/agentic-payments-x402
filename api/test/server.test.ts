import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CLIENT_ID, USER_POOL_ID } from './apoio.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

async function findPortaLivre(): Promise<number> {
  const servidor = createServer().listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = servidor.address() as AddressInfo;
  servidor.close();
  await once(servidor, 'close');
  return port;
}

function startServidor(env: Record<string, string>): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: RAIZ, env });
}

describe('servidor local', () => {
  it('escuta só em 127.0.0.1 e exige login', async () => {
    const porta = await findPortaLivre();
    const processo = startServidor({
      COGNITO_USER_POOL_ID: USER_POOL_ID,
      COGNITO_CLIENT_ID: CLIENT_ID,
      API_PORT: String(porta),
    });
    try {
      const [inicio] = (await once(processo.stdout, 'data')) as [Buffer];
      expect(JSON.parse(inicio.toString())).toEqual({
        mensagem: 'API ouvindo',
        endereco: '127.0.0.1',
        porta,
      });
      const resposta = await fetch(`http://127.0.0.1:${String(porta)}/tarefas`, {
        method: 'POST',
      });
      expect(resposta.status).toBe(401);
    } finally {
      processo.kill();
    }
  }, 20_000);

  it('não inicia com configuração inválida', async () => {
    const processo = startServidor({});
    const [erro] = (await once(processo.stderr, 'data')) as [Buffer];
    const [codigo] = (await once(processo, 'exit')) as [number];
    expect(codigo).toBe(1);
    expect(JSON.parse(erro.toString())).toMatchObject({ mensagem: 'Configuração inválida' });
  }, 20_000);
});
