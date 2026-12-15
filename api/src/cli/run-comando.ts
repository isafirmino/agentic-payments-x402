import { formatUsdc } from 'buyer/src/teto.js';
import { createClienteDaApi } from './cliente.js';
import { loadConfigDaCli } from './config.js';
import { MENSAGENS_DO_LOGIN, loginUsuario } from './login.js';
import type { DependenciasDoLogin } from './login.js';
import { parseArgumentos } from './parse-argumentos.js';
import { describeFalha, runConversa } from './run-conversa.js';
import type { Terminal } from './terminal.js';

export interface DependenciasDoComando extends DependenciasDoLogin {
  argumentos: string[];
  env: Record<string, string | undefined>;
  abrirTerminal: () => Terminal;
  getLargura: () => number;
}

export async function runComando(dependencias: DependenciasDoComando): Promise<number> {
  const { argumentos, env, enviar, escrever, abrirTerminal, getLargura } = dependencias;
  const entrada = parseArgumentos(argumentos);
  if (!entrada.ok) {
    escrever(entrada.erro);
    return 1;
  }
  const configuracao = loadConfigDaCli(env);
  if (!configuracao.ok) {
    escrever(['Configuração inválida:', ...configuracao.erros].join('\n'));
    return 1;
  }
  const { config } = configuracao;

  const login = await loginUsuario(config, dependencias);
  if (!login.ok) {
    escrever(MENSAGENS_DO_LOGIN[login.motivo]);
    return 1;
  }

  const cliente = createClienteDaApi(enviar, config.urlDaApi, login.token);
  const criada = await cliente.createTarefa(entrada.teto);
  if (!criada.ok) {
    escrever(`Não foi possível criar a tarefa. ${describeFalha(criada)}`);
    return 1;
  }
  const { tarefaId, teto } = criada.resumo;
  escrever(`Tarefa ${tarefaId} criada com teto de ${formatUsdc(teto)} USDC.`);
  escrever('Escreva a sua pergunta. Para encerrar, digite sair.');

  const terminal = abrirTerminal();
  try {
    return await runConversa({ cliente, terminal, tarefaId, escrever, getLargura });
  } finally {
    terminal.fechar();
  }
}
