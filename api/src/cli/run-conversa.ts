import type { ClienteDaApi, FalhaDaApi, FalhaDaMensagem } from './cliente.js';
import { formatResposta, formatResumo } from './format-resumo.js';
import type { Terminal } from './terminal.js';

export const TAMANHO_MAXIMO_DA_PERGUNTA = 2000;
export const MENSAGEM_DE_LOGIN =
  'A API não aceitou o seu login. O acesso vence 1 hora depois de entrar: rode o comando de novo para entrar.';
const AVISO_DE_COMPRA =
  'Pode ter havido compra, e o agente pode ainda estar trabalhando e comprando, dentro do teto. A pergunta não foi reenviada.';

export interface Conversa {
  cliente: ClienteDaApi;
  terminal: Terminal;
  tarefaId: string;
  escrever: (texto: string) => void;
  getLargura: () => number;
}

type Continuidade = 'continuar' | 'sem_login';

export function describeFalha(falha: FalhaDaApi): string {
  switch (falha.motivo) {
    case 'interrompido':
      return 'O pedido foi interrompido.';
    case 'nao_autenticado':
      return MENSAGEM_DE_LOGIN;
    case 'recusado':
    case 'incerto':
      return falha.mensagem;
  }
}

async function showResumo({ cliente, tarefaId, escrever }: Conversa): Promise<Continuidade> {
  const resultado = await cliente.getResumo(tarefaId);
  if (resultado.ok) {
    escrever(formatResumo(resultado.resumo));
    return 'continuar';
  }
  escrever(`Não foi possível mostrar o resumo agora. ${describeFalha(resultado)}`);
  return resultado.motivo === 'nao_autenticado' ? 'sem_login' : 'continuar';
}

async function showFalha(conversa: Conversa, falha: FalhaDaMensagem): Promise<Continuidade> {
  const { escrever } = conversa;
  switch (falha.motivo) {
    case 'interrompido':
      escrever(`A conversa foi encerrada antes da resposta. ${AVISO_DE_COMPRA}`);
      return 'continuar';
    case 'nao_autenticado':
      escrever(MENSAGEM_DE_LOGIN);
      return 'sem_login';
    case 'recusado':
      escrever(falha.mensagem);
      return 'continuar';
    case 'incerto':
      escrever(`${falha.mensagem} ${AVISO_DE_COMPRA}`);
      return showResumo(conversa);
    case 'agente':
      escrever(falha.mensagem);
      if (falha.resumo === null || falha.emAndamento) {
        escrever(AVISO_DE_COMPRA);
        return showResumo(conversa);
      }
      escrever(formatResumo(falha.resumo));
      return 'continuar';
  }
}

async function sendPergunta(conversa: Conversa, pergunta: string): Promise<Continuidade> {
  const { cliente, terminal, tarefaId, escrever } = conversa;
  escrever('Aguardando o agente. Pode levar alguns minutos.');
  const resultado = await cliente.sendMensagem(tarefaId, pergunta, terminal.interrupcao);
  if (!resultado.ok) {
    return showFalha(conversa, resultado);
  }
  const { resposta, resumo } = resultado.resposta;
  escrever(formatResposta(resposta, conversa.getLargura()));
  if (resumo === null) {
    return showResumo(conversa);
  }
  escrever(formatResumo(resumo));
  return 'continuar';
}

export async function runConversa(conversa: Conversa): Promise<number> {
  const { terminal, escrever } = conversa;
  for (
    let linha = await terminal.lerLinha();
    linha !== undefined;
    linha = await terminal.lerLinha()
  ) {
    const pergunta = linha.trim();
    if (pergunta.toLowerCase() === 'sair') {
      break;
    }
    if (pergunta === '') {
      continue;
    }
    if (pergunta.length > TAMANHO_MAXIMO_DA_PERGUNTA) {
      escrever('A pergunta precisa ter até 2000 caracteres. Ela não foi enviada.');
      continue;
    }
    if ((await sendPergunta(conversa, pergunta)) === 'sem_login') {
      return 1;
    }
  }
  escrever('\nConversa encerrada.');
  return (await showResumo(conversa)) === 'sem_login' ? 1 : 0;
}
