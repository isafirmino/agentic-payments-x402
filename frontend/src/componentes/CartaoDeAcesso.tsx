import { useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { answerDesafio, startLogin } from '../autenticacao/cognito.js';
import type { Desafio, FetchHttp, ResultadoDoLogin } from '../autenticacao/cognito.js';
import type { ResultadoDaConfig } from '../config.js';

export interface PropsDoCartaoDeAcesso {
  readonly config: ResultadoDaConfig;
  readonly enviar: FetchHttp;
  readonly virado: boolean;
  readonly onVirar: (virado: boolean) => void;
  readonly onEntrar: (token: string) => void;
}

interface PropsDoCampo {
  readonly id: string;
  readonly rotulo: string;
  readonly tipo: 'email' | 'password' | 'text';
  readonly preenchimento: string;
  readonly valor: string;
  readonly onChange: (valor: string) => void;
}

const TAMANHO_DO_CODIGO = 6;

function Campo({ id, rotulo, tipo, preenchimento, valor, onChange }: PropsDoCampo) {
  return (
    <div className="acesso-campo">
      <label htmlFor={id}>{rotulo}</label>
      <input
        id={id}
        type={tipo}
        required
        autoComplete={preenchimento}
        {...(preenchimento === 'one-time-code'
          ? { inputMode: 'numeric' as const, maxLength: TAMANHO_DO_CODIGO }
          : {})}
        value={valor}
        onChange={(evento) => {
          onChange(evento.target.value);
        }}
      />
    </div>
  );
}

export function CartaoDeAcesso({
  config,
  enviar,
  virado,
  onVirar,
  onEntrar,
}: PropsDoCartaoDeAcesso) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [resposta, setResposta] = useState('');
  const [repetida, setRepetida] = useState('');
  const [desafio, setDesafio] = useState<Desafio | null>(null);
  const [erro, setErro] = useState<string | null>(config.ok ? null : config.erro);
  const [processando, setProcessando] = useState(false);
  const processandoRef = useRef(false);
  const tentativa = useRef(0);
  const voltou = useRef(false);
  const botaoDeAcesso = useRef<HTMLButtonElement>(null);
  const formulario = useRef<HTMLFormElement>(null);

  useEffect(
    () => () => {
      tentativa.current += 1;
    },
    [],
  );

  const etapa = desafio?.tipo ?? 'entrada';
  useEffect(() => {
    if (virado) {
      formulario.current?.querySelector('input')?.focus({ preventScroll: true });
    } else if (voltou.current) {
      voltou.current = false;
      botaoDeAcesso.current?.focus({ preventScroll: true });
    }
  }, [virado, etapa]);

  function finishTentativa(resultado: ResultadoDoLogin): void {
    if (resultado.ok) {
      onEntrar(resultado.token);
      return;
    }
    if (resultado.motivo === 'desafio') {
      setDesafio(resultado.desafio);
      setSenha('');
      setResposta('');
      setRepetida('');
      return;
    }
    setErro(resultado.mensagem);
    setResposta('');
    setRepetida('');
    if (resultado.motivo === 'sessao_vencida') {
      setDesafio(null);
      setSenha('');
    }
  }

  async function submitAcesso(): Promise<void> {
    if (!config.ok || processandoRef.current) {
      return;
    }
    if (desafio?.tipo === 'nova_senha' && resposta !== repetida) {
      setErro('As duas senhas precisam ser iguais.');
      return;
    }
    if (desafio?.tipo === 'nova_senha' && resposta !== resposta.trim()) {
      setErro('A senha não pode começar nem terminar com espaço.');
      return;
    }
    tentativa.current += 1;
    const atual = tentativa.current;
    processandoRef.current = true;
    setProcessando(true);
    setErro(null);
    const resultado =
      desafio === null
        ? await startLogin(enviar, config.config, email.trim(), senha)
        : await answerDesafio(enviar, config.config, desafio, resposta.trim());
    if (tentativa.current === atual) {
      processandoRef.current = false;
      setProcessando(false);
      finishTentativa(resultado);
    }
  }

  function handleSubmit(evento: SyntheticEvent<HTMLFormElement>): void {
    evento.preventDefault();
    void submitAcesso();
  }

  function turnDeVolta(): void {
    tentativa.current += 1;
    processandoRef.current = false;
    voltou.current = true;
    setProcessando(false);
    setEmail('');
    setDesafio(null);
    setSenha('');
    setResposta('');
    setRepetida('');
    setErro(config.ok ? null : config.erro);
    onVirar(false);
  }

  return (
    <section
      id="acesso"
      className={virado ? 'acesso acesso-virado' : 'acesso'}
      aria-label="Acesso à sua viagem"
    >
      <div className="acesso-giro">
        <div className="acesso-face" aria-hidden={virado} inert={virado}>
          <p className="etiqueta-secao">Minhas Viagens</p>
          <h2 className="acesso-titulo">Seu passeio cabe no seu dia?</h2>
          <ol className="acesso-passos">
            <li>Entre e veja sua viagem e seu saldo para passeios.</li>
            <li>Conte ao agente o que você quer fazer. Ele confere vagas, preço e trajeto.</li>
            <li>Gostou? Toque em Reservar. O valor só sai do saldo com a sua confirmação.</li>
          </ol>
          <button
            ref={botaoDeAcesso}
            type="button"
            className="botao-sol"
            onClick={() => {
              onVirar(true);
            }}
          >
            Acessar minha viagem
          </button>
          <p className="entrada-nota">Acesso só para contas convidadas. Saldo e dados fictícios.</p>
        </div>

        <div className="acesso-face acesso-verso" aria-hidden={!virado} inert={!virado}>
          <form ref={formulario} className="acesso-formulario" onSubmit={handleSubmit}>
            <h2 className="acesso-titulo">
              {etapa === 'entrada' && 'Entre na sua conta'}
              {etapa === 'nova_senha' && 'Crie sua senha'}
              {etapa === 'codigo' && 'Confirme que é você'}
            </h2>
            {etapa === 'entrada' && (
              <>
                <Campo
                  id="acesso-email"
                  rotulo="E-mail"
                  tipo="email"
                  preenchimento="username"
                  valor={email}
                  onChange={setEmail}
                />
                <Campo
                  id="acesso-senha"
                  rotulo="Senha"
                  tipo="password"
                  preenchimento="current-password"
                  valor={senha}
                  onChange={setSenha}
                />
              </>
            )}
            {etapa === 'nova_senha' && (
              <>
                <p className="entrada-texto">
                  É o seu primeiro acesso. Troque a senha do convite por uma sua, com 12 caracteres
                  ou mais, maiúscula, minúscula, número e símbolo.
                </p>
                <Campo
                  id="acesso-nova-senha"
                  rotulo="Nova senha"
                  tipo="password"
                  preenchimento="new-password"
                  valor={resposta}
                  onChange={setResposta}
                />
                <Campo
                  id="acesso-repetir-senha"
                  rotulo="Repita a nova senha"
                  tipo="password"
                  preenchimento="new-password"
                  valor={repetida}
                  onChange={setRepetida}
                />
              </>
            )}
            {etapa === 'codigo' && (
              <Campo
                id="acesso-codigo"
                rotulo="Código do aplicativo autenticador"
                tipo="text"
                preenchimento="one-time-code"
                valor={resposta}
                onChange={setResposta}
              />
            )}
            {erro !== null && (
              <div role="alert" className="alerta-erro">
                {erro}
              </div>
            )}
            <button type="submit" className="botao-primario" disabled={!config.ok || processando}>
              {processando ? 'Entrando...' : 'Entrar'}
            </button>
            <button type="button" className="botao-texto" onClick={turnDeVolta}>
              Voltar
            </button>
            {etapa === 'entrada' && (
              <p className="entrada-nota">Esqueceu a senha? Fale com quem enviou o seu convite.</p>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
