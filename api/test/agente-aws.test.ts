import type {
  InvokeAgentRuntimeCommandInput,
  InvokeAgentRuntimeCommandOutput,
} from '@aws-sdk/client-bedrock-agentcore';
import { describe, expect, it, vi } from 'vitest';
import { TAMANHO_MAXIMO_DO_FLUXO, createInvocadorAgentCore } from '../src/agente.js';
import { loadConfig } from '../src/config.js';

const TAREFA_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const RUNTIME_ARN =
  'arn:aws:bedrock-agentcore:us-east-1:123456789012:runtime/agentic_payments_agente-abc123';

function createStream(partes: readonly string[]): AsyncIterable<Uint8Array> {
  return {
    [Symbol.asyncIterator]: async function* () {
      for (const parte of partes) {
        await Promise.resolve();
        yield new TextEncoder().encode(parte);
      }
    },
  };
}

describe('createInvocadorAgentCore', () => {
  it('invoca o AgentCore Runtime com runtimeSessionId igual à tarefa e lê o fluxo SSE', async () => {
    const resumo = {
      tarefaId: TAREFA_ID,
      teto: '50000',
      disponivel: '20000',
      reservado: '0',
      gastoConfirmado: '30000',
      compras: [],
      avisos: [],
    };
    const entradas: InvokeAgentRuntimeCommandInput[] = [];
    const invocar = createInvocadorAgentCore({
      runtimeArn: RUNTIME_ARN,
      enviar: (entrada) => {
        entradas.push(entrada);
        const resposta = {
          $metadata: {},
          statusCode: 200,
          contentType: 'text/event-stream; charset=utf-8',
          response: createStream([
            'data: "Sessão às "\n\n',
            'data: "16h."\n\n',
            `data: ${JSON.stringify({ resumo })}\n\n`,
          ]),
        } as unknown as InvokeAgentRuntimeCommandOutput;
        return Promise.resolve(resposta);
      },
    });

    const resultado = await invocar({ tarefaId: TAREFA_ID, pergunta: 'Barco hoje?' });
    expect(resultado).toEqual({ ok: true, resposta: 'Sessão às 16h.', resumo });
    expect(entradas[0]?.agentRuntimeArn).toBe(RUNTIME_ARN);
    expect(entradas[0]?.runtimeSessionId).toBe(TAREFA_ID);
    expect(entradas[0]?.accept).toBe('text/event-stream');
  });

  it('trata status 429, 5xx, content-type errado, fluxo grande demais e prazo vencido', async () => {
    const destruir = vi.fn();
    const cancelar = vi.fn(() => Promise.resolve());
    const enviar = vi
      .fn<
        (
          entrada: InvokeAgentRuntimeCommandInput,
          sinal: AbortSignal,
        ) => Promise<InvokeAgentRuntimeCommandOutput>
      >()
      .mockResolvedValueOnce({
        $metadata: {},
        statusCode: 429,
        contentType: 'application/json',
        response: { destroy: destruir },
      } as unknown as InvokeAgentRuntimeCommandOutput)
      .mockResolvedValueOnce({
        $metadata: {},
        statusCode: 503,
        contentType: 'application/json',
      })
      .mockResolvedValueOnce({
        $metadata: {},
        statusCode: 200,
        contentType: 'application/json',
      })
      .mockResolvedValueOnce({
        $metadata: {},
        statusCode: 200,
        contentType: 'text/event-stream',
        response: Object.assign(createStream(['x'.repeat(TAMANHO_MAXIMO_DO_FLUXO + 1)]), {
          cancel: cancelar,
        }),
      } as unknown as InvokeAgentRuntimeCommandOutput)
      .mockResolvedValueOnce({
        $metadata: {},
        statusCode: 200,
        contentType: 'text/event-stream',
      })
      .mockRejectedValueOnce(Object.assign(new Error('limite'), { name: 'ThrottlingException' }));

    const invocar = createInvocadorAgentCore({ runtimeArn: RUNTIME_ARN, enviar });

    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'fora_do_ar',
      resumo: null,
    });
    expect(destruir).toHaveBeenCalledTimes(1);
    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'fora_do_ar',
      resumo: null,
    });
    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'resposta_invalida',
      resumo: null,
    });
    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'resposta_invalida',
      resumo: null,
    });
    expect(cancelar).toHaveBeenCalledTimes(1);
    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'resposta_invalida',
      resumo: null,
    });
    expect(await invocar({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'fora_do_ar',
      resumo: null,
    });

    const invocarLento = createInvocadorAgentCore({
      runtimeArn: RUNTIME_ARN,
      prazoMs: 10,
      enviar: (_entrada, sinal) =>
        new Promise((_resolve, reject) => {
          sinal.addEventListener('abort', () => {
            reject(new Error('abortado'));
          });
        }),
    });
    expect(await invocarLento({ tarefaId: TAREFA_ID, pergunta: 'Oi' })).toEqual({
      ok: false,
      motivo: 'prazo',
      resumo: null,
    });
  });
});

describe('loadConfig em Lambda com AGENTE_RUNTIME_ARN', () => {
  const base = {
    COGNITO_USER_POOL_ID: 'us-east-1_Exemplo12',
    COGNITO_CLIENT_ID: 'cliente123456',
  };

  it('aceita AGENTE_RUNTIME_ARN válido', () => {
    const resultado = loadConfig({ ...base, AGENTE_RUNTIME_ARN: RUNTIME_ARN });
    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      expect(resultado.config.agenteRuntimeArn).toBe(RUNTIME_ARN);
    }
  });

  it('recusa AGENTE_RUNTIME_ARN inválido e exige destino explícito em Lambda', () => {
    expect(loadConfig({ ...base, AGENTE_RUNTIME_ARN: 'arn:invalido' }).ok).toBe(false);
    const semDestinoNaLambda = loadConfig({
      ...base,
      AWS_LAMBDA_FUNCTION_NAME: 'AgenticPayments-Api',
    });
    expect(semDestinoNaLambda.ok).toBe(false);
    expect(
      loadConfig({
        ...base,
        AWS_LAMBDA_FUNCTION_NAME: 'AgenticPayments-Api',
        AGENTE_RUNTIME_ARN: RUNTIME_ARN,
      }).ok,
    ).toBe(true);
  });
});
