import type { Compra, Resumo } from '../api/cliente.js';
import { buildLinkBasescan } from '../dominio/basescan.js';
import { formatUsdc, parseTeto } from '../dominio/teto.js';

export interface PropsDoPainelOrcamento {
  readonly resumo: Resumo | null;
  readonly tetoTexto: string;
  readonly atualizando: boolean;
  readonly erroAtualizacao: string | null;
  readonly desabilitado: boolean;
  readonly respondendo?: boolean;
  readonly onAtualizar: () => void;
}

const ROTAS_LEGIVEIS = new Map<string, string>([
  ['agenda', 'Agenda (diária)'],
  ['bilheteria', 'Bilheteria (tempo real)'],
  ['mobilidade', 'Mobilidade (trajeto)'],
]);

const ESTADOS_LEGIVEIS = new Map<string, string>([
  ['confirmada', 'Confirmada'],
  ['pendente', 'Pendente'],
  ['incerta', 'Incerta'],
  ['liberada', 'Liberada'],
]);

function describeRota(rota: string): string {
  return ROTAS_LEGIVEIS.get(rota) ?? rota;
}

function describeEstado(estado: string): string {
  return ESTADOS_LEGIVEIS.get(estado) ?? estado;
}

function calculatePercentualUsado(resumo: Resumo): number {
  if (resumo.teto <= 0n) {
    return 0;
  }
  const usado = resumo.gastoConfirmado + resumo.reservado;
  if (usado <= 0n) {
    return 0;
  }
  const percentual = Number((usado * 100n) / resumo.teto);
  return Math.min(100, Math.max(0, percentual));
}

function renderCompra(compra: Compra, indice: number) {
  const link = buildLinkBasescan(compra.hash);
  const classeEstado =
    compra.estado === 'confirmada'
      ? 'estado-compra estado-confirmada'
      : compra.estado === 'incerta' || compra.estado === 'pendente'
        ? 'estado-compra estado-pendente'
        : 'estado-compra estado-neutra';

  return (
    <li key={compra.reservaId ?? `${compra.rota}-${String(indice)}`} className="item-compra">
      <div className="compra-topo">
        <span className="compra-rota">{describeRota(compra.rota)}</span>
        <span className="compra-valor">{formatUsdc(compra.valor)} USDC</span>
      </div>
      <div className="compra-detalhes">
        <span className={classeEstado}>{describeEstado(compra.estado)}</span>
        {link !== null && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="link-basescan">
            Ver na Base Sepolia ↗
          </a>
        )}
      </div>
    </li>
  );
}

export function PainelOrcamento({
  resumo,
  tetoTexto,
  atualizando,
  erroAtualizacao,
  desabilitado,
  respondendo = false,
  onAtualizar,
}: PropsDoPainelOrcamento) {
  if (resumo === null) {
    const validacao = parseTeto(tetoTexto);
    return (
      <aside className="cartao-painel" aria-labelledby="titulo-orcamento">
        <p className="etiqueta-secao">Transparência x402</p>
        <h2 id="titulo-orcamento" className="painel-titulo">
          Orçamento e consultas
        </h2>
        <p className="painel-descricao">
          O teto é controlado pelo backend. Assim que você enviar o primeiro pedido, as compras
          autorizadas e o total gasto aparecem aqui.
        </p>

        <dl className="grade-saldos">
          <div>
            <dt>Teto selecionado</dt>
            <dd>{validacao.ok ? `${formatUsdc(validacao.unidades)} USDC` : 'Valor inválido'}</dd>
          </div>
          <div>
            <dt>Gasto confirmado</dt>
            <dd>0,00 USDC</dd>
          </div>
        </dl>

        <div className="referencia-precos">
          <p className="referencia-titulo">Referência de consultas do assistente</p>
          <ul className="lista-precos">
            <li>Catálogo de atrações: grátis</li>
            <li>Agenda (diária): 0,01 USDC</li>
            <li>Mobilidade (trajeto): 0,02 USDC</li>
            <li>Bilheteria (vagas ao vivo): 0,03 USDC</li>
          </ul>
        </div>
      </aside>
    );
  }

  const percentual = calculatePercentualUsado(resumo);

  return (
    <aside className="cartao-painel" aria-labelledby="titulo-orcamento">
      <div className="painel-cabecalho">
        <div>
          <p className="etiqueta-secao">Transparência x402</p>
          <h2 id="titulo-orcamento" className="painel-titulo">
            Orçamento e consultas
          </h2>
        </div>
        <button
          type="button"
          className="botao-contorno botao-pequeno"
          disabled={desabilitado || atualizando}
          onClick={onAtualizar}
        >
          {atualizando ? 'Atualizando...' : 'Atualizar resumo'}
        </button>
      </div>

      <div
        className="barra-orcamento"
        role="progressbar"
        aria-label="Uso do teto da tarefa"
        aria-valuenow={percentual}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="barra-orcamento-preenchimento"
          style={{ width: `${String(percentual)}%` }}
        />
      </div>

      <dl className="grade-saldos">
        <div>
          <dt>Teto da tarefa</dt>
          <dd>{formatUsdc(resumo.teto)} USDC</dd>
        </div>
        <div>
          <dt>Total gasto</dt>
          <dd>{formatUsdc(resumo.gastoConfirmado)} USDC</dd>
        </div>
        <div>
          <dt>Reservado</dt>
          <dd>{formatUsdc(resumo.reservado)} USDC</dd>
        </div>
        <div>
          <dt>Disponível</dt>
          <dd>{formatUsdc(resumo.disponivel)} USDC</dd>
        </div>
      </dl>

      {respondendo && (
        <p className="painel-descricao">Os totais e a lista são atualizados no fim da resposta.</p>
      )}

      {erroAtualizacao !== null && (
        <div role="alert" className="alerta-erro">
          {erroAtualizacao}
        </div>
      )}

      {resumo.avisos.length > 0 && (
        <div role="status" className="alerta-aviso">
          {resumo.avisos.map((aviso, indice) => (
            <p key={`aviso-${String(indice)}`} className="aviso-item">
              {aviso}
            </p>
          ))}
        </div>
      )}

      <div className="secao-compras">
        <h3 className="compras-titulo">Informações compradas</h3>
        {resumo.compras.length === 0 ? (
          <p className="compras-vazio">Nenhuma compra paga registrada nesta tarefa.</p>
        ) : (
          <ul className="lista-compras">
            {resumo.compras.map((compra, indice) => renderCompra(compra, indice))}
          </ul>
        )}
      </div>
    </aside>
  );
}
