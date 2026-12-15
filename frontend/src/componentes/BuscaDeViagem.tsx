import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { formatDia, formatReais } from '../dominio/reais.js';
import { CARROS, HOTEIS, PASSEIOS } from '../dominio/vitrine.js';
import type { ItemDaVitrine } from '../dominio/vitrine.js';
import { AEROPORTOS, searchVoos } from '../dominio/voos.js';
import type { BuscaDeVoos, ResultadoDaBusca, Voo } from '../dominio/voos.js';

export interface PropsDaBusca {
  readonly agora: Date;
  readonly onPedir: (pedido: string) => void;
}

type Aba = 'voos' | 'passeios' | 'hoteis' | 'carros';

const ABAS: readonly { id: Aba; nome: string }[] = [
  { id: 'voos', nome: 'Voos' },
  { id: 'passeios', nome: 'Passeios' },
  { id: 'hoteis', nome: 'Hotéis' },
  { id: 'carros', nome: 'Carros' },
];

const DIA_MS = 24 * 60 * 60 * 1000;

function formatDataIso(data: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(data);
}

function describeRota(origem: string, destino: string): string {
  const cidade = (codigo: string) =>
    AEROPORTOS.find((aeroporto) => aeroporto.codigo === codigo)?.cidade ?? codigo;
  return `${cidade(origem)} → ${cidade(destino)}`;
}

function ListaDeVoos({ titulo, voos }: { readonly titulo: string; readonly voos: readonly Voo[] }) {
  return (
    <div>
      <h3 className="busca-trecho">{titulo}</h3>
      <ul className="busca-voos">
        {voos.map((voo) => (
          <li key={voo.numero} className="voo">
            <span className="voo-horario">
              {voo.saida} → {voo.chegada}
            </span>
            <span className="voo-detalhe">
              {voo.numero} · {voo.duracao} · direto
            </span>
            <span className="voo-preco">{formatReais(voo.precoCentavos)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ListaDaVitrine({
  itens,
  unidade,
}: {
  readonly itens: readonly ItemDaVitrine[];
  readonly unidade: string;
}) {
  return (
    <>
      <ul className="busca-vitrine">
        {itens.map(({ nome, descricao, preco }) => (
          <li key={nome}>
            <strong>{nome}</strong>
            <span>{descricao}</span>
            <span className="voo-preco">
              {preco} <small>por {unidade}</small>
            </span>
          </li>
        ))}
      </ul>
      <p className="busca-nota">
        Exemplos para a demonstração. Aqui só os passeios são reservados.
      </p>
    </>
  );
}

function CampoDeCidade({
  rotulo,
  id,
  valor,
  onChange,
}: {
  readonly rotulo: string;
  readonly id: string;
  readonly valor: string;
  readonly onChange: (valor: string) => void;
}) {
  return (
    <div className="busca-campo">
      <label htmlFor={id}>{rotulo}</label>
      <select
        id={id}
        value={valor}
        onChange={(evento) => {
          onChange(evento.target.value);
        }}
      >
        {AEROPORTOS.map(({ codigo, cidade }) => (
          <option key={codigo} value={codigo}>
            {cidade} ({codigo})
          </option>
        ))}
      </select>
    </div>
  );
}

function BuscaPorVoos({ agora }: { readonly agora: Date }) {
  const hoje = formatDataIso(agora);
  const [busca, setBusca] = useState<BuscaDeVoos>({
    origem: 'GRU',
    destino: 'FLN',
    ida: formatDataIso(new Date(agora.getTime() + 7 * DIA_MS)),
    volta: formatDataIso(new Date(agora.getTime() + 14 * DIA_MS)),
  });
  const [resultado, setResultado] = useState<ResultadoDaBusca | null>(null);

  function changeBusca(mudanca: Partial<BuscaDeVoos>): void {
    setBusca((anterior) => ({ ...anterior, ...mudanca }));
    setResultado(null);
  }

  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    setResultado(searchVoos(busca, hoje));
  }

  return (
    <>
      <form className="busca-formulario" onSubmit={handleSubmit} noValidate>
        <CampoDeCidade
          rotulo="Origem"
          id="busca-origem"
          valor={busca.origem}
          onChange={(origem) => {
            changeBusca({ origem });
          }}
        />
        <CampoDeCidade
          rotulo="Destino"
          id="busca-destino"
          valor={busca.destino}
          onChange={(destino) => {
            changeBusca({ destino });
          }}
        />
        <div className="busca-campo">
          <label htmlFor="busca-ida">Ida</label>
          <input
            id="busca-ida"
            type="date"
            min={hoje}
            value={busca.ida}
            onChange={(evento) => {
              changeBusca({ ida: evento.target.value });
            }}
          />
        </div>
        <div className="busca-campo">
          <label htmlFor="busca-volta">Volta (opcional)</label>
          <input
            id="busca-volta"
            type="date"
            min={busca.ida}
            value={busca.volta}
            onChange={(evento) => {
              changeBusca({ volta: evento.target.value });
            }}
          />
        </div>
        <button type="submit" className="botao-sol">
          Buscar voos
        </button>
      </form>
      <div aria-live="polite">
        {resultado !== null && !resultado.ok && <p className="alerta-erro">{resultado.erro}</p>}
        {resultado?.ok === true && (
          <div className="busca-resultado">
            <ListaDeVoos
              titulo={`Ida · ${describeRota(busca.origem, busca.destino)} · ${formatDia(busca.ida)}`}
              voos={resultado.ida}
            />
            {resultado.volta.length > 0 && (
              <ListaDeVoos
                titulo={`Volta · ${describeRota(busca.destino, busca.origem)} · ${formatDia(busca.volta)}`}
                voos={resultado.volta}
              />
            )}
            <p className="busca-nota">
              Voos e preços por pessoa simulados. Aqui só os passeios são reservados.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

function BuscaPorPasseios({ onPedir }: { readonly onPedir: (pedido: string) => void }) {
  const [passeio, setPasseio] = useState('barco-baia');
  const [pessoas, setPessoas] = useState('2');

  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    const escolhido = PASSEIOS.find(({ id }) => id === passeio);
    if (escolhido !== undefined) {
      const grupo = pessoas === '1' ? 'Vou sozinho(a).' : `Somos ${pessoas} pessoas.`;
      onPedir(`${grupo} ${escolhido.pedido}`);
    }
  }

  return (
    <form className="busca-formulario busca-formulario-curto" onSubmit={handleSubmit}>
      <div className="busca-campo">
        <label htmlFor="busca-passeio">Passeio em Florianópolis</label>
        <select
          id="busca-passeio"
          value={passeio}
          onChange={(evento) => {
            setPasseio(evento.target.value);
          }}
        >
          {PASSEIOS.map(({ id, nome }) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </select>
      </div>
      <div className="busca-campo">
        <label htmlFor="busca-pessoas">Pessoas</label>
        <select
          id="busca-pessoas"
          value={pessoas}
          onChange={(evento) => {
            setPessoas(evento.target.value);
          }}
        >
          {Array.from({ length: 10 }, (_valor, indice) => String(indice + 1)).map((numero) => (
            <option key={numero}>{numero}</option>
          ))}
        </select>
      </div>
      <button type="submit" className="botao-sol">
        Ver com o agente
      </button>
    </form>
  );
}

export function BuscaDeViagem({ agora, onPedir }: PropsDaBusca) {
  const [aba, setAba] = useState<Aba>('voos');

  return (
    <section className="busca" aria-label="Planeje sua viagem">
      <div className="busca-abas" role="group" aria-label="O que você procura">
        {ABAS.map(({ id, nome }) => (
          <button
            key={id}
            type="button"
            className="busca-aba"
            aria-pressed={aba === id}
            onClick={() => {
              setAba(id);
            }}
          >
            {nome}
          </button>
        ))}
      </div>
      <div className="busca-painel">
        {aba === 'voos' && <BuscaPorVoos agora={agora} />}
        {aba === 'passeios' && <BuscaPorPasseios onPedir={onPedir} />}
        {aba === 'hoteis' && <ListaDaVitrine itens={HOTEIS} unidade="noite" />}
        {aba === 'carros' && <ListaDaVitrine itens={CARROS} unidade="dia" />}
      </div>
    </section>
  );
}
