import { useState } from 'react';
import type { ReactNode } from 'react';
import { formatUsdc, parseTeto } from '../dominio/teto.js';

export interface PropsDasOpcoesAvancadas {
  readonly tetoTexto: string;
  readonly tetoTravado: bigint | null;
  readonly desabilitado: boolean;
  readonly onTetoChange: (valor: string) => void;
  readonly children?: ReactNode;
}

export function OpcoesAvancadas({
  tetoTexto,
  tetoTravado,
  desabilitado,
  onTetoChange,
  children,
}: PropsDasOpcoesAvancadas) {
  const [aberto, setAberto] = useState(false);
  const validacao = parseTeto(tetoTexto);

  return (
    <section className="opcoes-avancadas" aria-label="Opções avançadas">
      <button
        type="button"
        className="opcoes-alternar"
        aria-expanded={aberto}
        aria-controls="painel-opcoes-avancadas"
        onClick={() => {
          setAberto((anterior) => !anterior);
        }}
      >
        {aberto ? '▾' : '▸'} Opções avançadas
      </button>

      {aberto && (
        <div id="painel-opcoes-avancadas" className="opcoes-corpo">
          <p className="opcoes-ajuda">
            Para quem acompanha a demonstração: quanto o assistente pode gastar em consultas pagas e
            o que ele consultou.
          </p>
          {tetoTravado !== null ? (
            <div className="opcoes-travadas" aria-live="polite">
              <span className="opcoes-travadas-titulo">
                Teto desta tarefa: <strong>{formatUsdc(tetoTravado)} USDC</strong> (travado)
              </span>
              <span className="opcoes-travadas-nota">
                Definido fora do chat pelo backend. Use Nova conversa para escolher outro teto.
              </span>
            </div>
          ) : (
            <div>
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
          {children}
        </div>
      )}
    </section>
  );
}
