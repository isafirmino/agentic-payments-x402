import { useState } from 'react';
import { formatUsdc, parseTeto } from '../dominio/teto.js';

export interface PropsDasOpcoesAvancadas {
  readonly tetoTexto: string;
  readonly tetoTravado: bigint | null;
  readonly desabilitado: boolean;
  readonly onTetoChange: (valor: string) => void;
}

export function OpcoesAvancadas({
  tetoTexto,
  tetoTravado,
  desabilitado,
  onTetoChange,
}: PropsDasOpcoesAvancadas) {
  const [aberto, setAberto] = useState(false);

  if (tetoTravado !== null) {
    return (
      <div className="opcoes-travadas" aria-live="polite">
        <span className="opcoes-travadas-titulo">
          Teto desta tarefa: <strong>{formatUsdc(tetoTravado)} USDC</strong> (travado)
        </span>
        <span className="opcoes-travadas-nota">
          Definido fora do chat pelo backend. Use Nova conversa para escolher outro teto.
        </span>
      </div>
    );
  }

  const validacao = parseTeto(tetoTexto);

  return (
    <div className="opcoes-avancadas">
      <button
        type="button"
        className="opcoes-alternar"
        aria-expanded={aberto}
        aria-controls="painel-opcoes-avancadas"
        onClick={() => {
          setAberto((anterior) => !anterior);
        }}
      >
        <span>{aberto ? '▾' : '▸'} Opções avançadas</span>
        <span className="opcoes-resumo">
          Teto: {validacao.ok ? `${formatUsdc(validacao.unidades)} USDC` : 'valor inválido'}
        </span>
      </button>

      {aberto && (
        <div id="painel-opcoes-avancadas" className="opcoes-corpo">
          <label htmlFor="campo-teto" className="opcoes-rotulo">
            Teto de gasto da tarefa (USDC de teste)
          </label>
          <input
            id="campo-teto"
            type="text"
            inputMode="decimal"
            className="opcoes-input"
            value={tetoTexto}
            disabled={desabilitado}
            onChange={(evento) => {
              onTetoChange(evento.target.value);
            }}
          />
          <p className="opcoes-ajuda">
            Padrão 0,05 USDC · 0 desativa compras pagas · máximo 1,00 USDC. O valor fica travado
            assim que a conversa começar e nunca muda pelo chat.
          </p>
          {validacao.ok && validacao.unidades === 0n && (
            <p className="opcoes-nota-zero">
              Com teto 0,00 USDC, o assistente responde apenas com dados gratuitos.
            </p>
          )}
          {!validacao.ok && (
            <p role="alert" className="opcoes-erro">
              {validacao.erro}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
