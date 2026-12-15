import type { ReactNode } from 'react';

type Bloco =
  | { readonly tipo: 'paragrafo'; readonly linhas: readonly string[] }
  | { readonly tipo: 'lista'; readonly itens: readonly string[] };

const PADRAO_ITEM_LISTA = /^\s*(?:[-*•])\s+(.+)$/;
const PADRAO_DESTAQUE = /\*\*([^*]+)\*\*|\*([^\s*](?:[^*]*[^\s*])?)\*/g;

function renderLinha(linha: string, prefixo: string): ReactNode[] {
  const partes: ReactNode[] = [];
  let ultimoIndice = 0;
  let contador = 0;

  for (const ocorrencia of linha.matchAll(PADRAO_DESTAQUE)) {
    const inicio = ocorrencia.index;
    const [marcado, negrito, italico] = ocorrencia;
    if (inicio > ultimoIndice) {
      partes.push(linha.slice(ultimoIndice, inicio));
    }
    contador += 1;
    const chave = `${prefixo}-b-${String(contador)}`;
    partes.push(
      negrito === undefined ? (
        <em key={chave}>{italico}</em>
      ) : (
        <strong key={chave}>{negrito}</strong>
      ),
    );
    ultimoIndice = inicio + marcado.length;
  }

  if (ultimoIndice < linha.length) {
    partes.push(linha.slice(ultimoIndice));
  }

  return partes;
}

function parseBlocos(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  const linhas = texto.replace(/\r\n?/g, '\n').split('\n');
  let paragrafoAtual: string[] = [];
  let listaAtual: string[] = [];

  const closeParagrafo = () => {
    if (paragrafoAtual.length > 0) {
      blocos.push({ tipo: 'paragrafo', linhas: paragrafoAtual });
      paragrafoAtual = [];
    }
  };

  const closeLista = () => {
    if (listaAtual.length > 0) {
      blocos.push({ tipo: 'lista', itens: listaAtual });
      listaAtual = [];
    }
  };

  for (const linha of linhas) {
    if (linha.trim() === '') {
      closeParagrafo();
      closeLista();
      continue;
    }

    const item = PADRAO_ITEM_LISTA.exec(linha);
    if (item?.[1] !== undefined) {
      closeParagrafo();
      listaAtual.push(item[1]);
    } else {
      closeLista();
      paragrafoAtual.push(linha);
    }
  }

  closeParagrafo();
  closeLista();
  return blocos;
}

export interface PropsDoTextoSeguro {
  readonly texto: string;
}

export function TextoSeguro({ texto }: PropsDoTextoSeguro) {
  const blocos = parseBlocos(texto);

  return (
    <div className="texto-seguro">
      {blocos.map((bloco, indiceBloco) => {
        if (bloco.tipo === 'lista') {
          return (
            <ul key={`lista-${String(indiceBloco)}`} className="texto-seguro-lista">
              {bloco.itens.map((item, indiceItem) => (
                <li key={`item-${String(indiceBloco)}-${String(indiceItem)}`}>
                  {renderLinha(item, `l-${String(indiceBloco)}-${String(indiceItem)}`)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={`paragrafo-${String(indiceBloco)}`} className="texto-seguro-paragrafo">
            {bloco.linhas.map((linha, indiceLinha) => (
              <span key={`linha-${String(indiceBloco)}-${String(indiceLinha)}`}>
                {indiceLinha > 0 && <br />}
                {renderLinha(linha, `p-${String(indiceBloco)}-${String(indiceLinha)}`)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
