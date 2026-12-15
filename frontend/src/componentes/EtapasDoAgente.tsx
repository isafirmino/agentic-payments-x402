import type { Compra, EtapaDoAgente } from '../api/cliente.js';
import { buildLinkBasescan } from '../dominio/basescan.js';
import { describeEtapa } from '../dominio/etapa.js';

export interface PropsDasEtapas {
  readonly etapas: readonly EtapaDoAgente[];
  readonly compras: readonly Compra[];
}

const ICONES: Record<EtapaDoAgente['situacao'], string> = {
  iniciada: '…',
  concluida: '✓',
  paga: '✓',
  incerta: '?',
  bloqueada: '✕',
  repetida: '↺',
  falhou: '!',
};

const SELOS: Record<EtapaDoAgente['situacao'], string> = {
  iniciada: 'Em andamento',
  concluida: 'Concluída',
  paga: 'Pagamento confirmado',
  incerta: 'Aguardando confirmação',
  bloqueada: 'Bloqueada pelo teto',
  repetida: 'Consulta repetida',
  falhou: 'Não concluída',
};

export function EtapasDoAgente({ etapas, compras }: PropsDasEtapas) {
  if (etapas.length === 0) {
    return null;
  }
  const descricoes = etapas.map((etapa) => ({ id: etapa.id, ...describeEtapa(etapa, compras) }));
  const comprou = descricoes.some(({ situacao }) => situacao === 'paga');

  return (
    <div className="etapas">
      <p className="etapas-titulo">O que o agente fez</p>
      <ol className="etapas-lista">
        {descricoes.map(({ id, titulo, detalhe, preco, situacao, hash }) => {
          const link = buildLinkBasescan(hash);
          return (
            <li key={id} className={`etapa etapa-${situacao}`}>
              <span className="etapa-icone" aria-hidden="true">
                {ICONES[situacao]}
              </span>
              <div className="etapa-corpo">
                <p className="etapa-texto">{titulo}</p>
                {detalhe !== '' && <p className="etapa-detalhe">{detalhe}</p>}
                <p className="etapa-rodape">
                  <span>{SELOS[situacao]}</span>
                  {link !== null && (
                    <a href={link} target="_blank" rel="noopener noreferrer">
                      Ver pagamento ↗
                    </a>
                  )}
                </p>
              </div>
              {preco !== '' && <span className="etapa-preco">{preco}</span>}
            </li>
          );
        })}
      </ol>
      {comprou && (
        <p className="etapas-nota">
          O agente compra informação para montar o roteiro. Nenhum ingresso ou lugar foi reservado.
        </p>
      )}
    </div>
  );
}
