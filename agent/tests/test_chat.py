import json
import signal
import threading
import time
from typing import Any

import httpx
import pytest
from botocore.exceptions import ClientError, EndpointConnectionError, NoCredentialsError, UnauthorizedSSOTokenError
from strands import Agent
from strands.types.exceptions import EventLoopException, MaxTokensReachedException, ModelThrottledException

from agente import chat
from agente.buyer import ClienteDoBuyer
from agente.chat import (
    CODIGO_DE_INTERRUPCAO,
    Terminal,
    describe_erro_do_modelo,
    main,
    run_chat,
    write_erro,
    write_saida,
)
from agente.config import NOME_DA_TABELA
from agente.conversa import Conversa, create_agente, create_ferramentas
from agente.credencial import CredencialRecusadaError
from agente.resumo import RESUMO_INDISPONIVEL
from tests.apoio import ModeloRoteiro, build_resposta
from tests.falsos import BUYER, CONFIG, CONTA_FICTICIA, EXEMPLOS, TAREFA, ModeloComFalha, ServicosFalsos

COMPRA = {"ferramenta": "comprar_bilheteria", "argumentos": {"tipo": "barco", "pessoas": 4}}
ARN = f"arn:aws:iam::{CONTA_FICTICIA}:user/agente"


class TerminalFalso:
    def __init__(self, entradas: list[str | BaseException], interromper_em: str | None = None) -> None:
        self.entradas = list(entradas)
        self.interromper_em = interromper_em
        self.avisos: list[str] = []
        self.saida: list[str] = []
        self.erros: list[str] = []

    def ler(self, aviso: str) -> str:
        self.avisos.append(aviso)
        entrada = self.entradas.pop(0)
        if isinstance(entrada, BaseException):
            raise entrada
        return entrada

    def escrever(self, texto: str) -> None:
        if texto == self.interromper_em:
            self.interromper_em = None
            raise KeyboardInterrupt
        self.saida.append(texto)

    def create(self) -> Terminal:
        return Terminal(ler=self.ler, escrever=self.escrever, escrever_erro=self.erros.append)

    def get_texto(self) -> str:
        return "".join(self.saida)


class Chat:
    def __init__(self, respostas: list[dict[str, Any]], entradas: list[str | BaseException]) -> None:
        self.servicos = ServicosFalsos()
        cliente_http = self.servicos.create_cliente()
        self.modelo = ModeloComFalha(respostas)
        self.agente: Agent = create_agente(self.modelo, create_ferramentas(CONFIG, cliente_http))
        self.cliente = ClienteDoBuyer(BUYER, cliente_http)
        self.terminal = TerminalFalso(entradas)
        self.conversa = Conversa(TAREFA)

    def run(self) -> int:
        return run_chat(self.agente, self.conversa, self.cliente, self.terminal.create())


def test_dois_turnos_com_resumo_do_buyer_depois_de_cada_um() -> None:
    conversa = Chat(
        [COMPRA, {"texto": "Há vagas às 14h30."}, COMPRA, {"texto": "Continua às 14h30."}],
        ["Somos 4, barco hoje?", "   ", "E agora?", "sair"],
    )
    assert conversa.run() == 0
    texto = conversa.terminal.get_texto()
    assert "Há vagas às 14h30." in texto
    assert "Continua às 14h30." in texto
    assert len(conversa.servicos.compras) == 1
    assert len(conversa.servicos.resumos) == 3
    assert texto.count("Gasto confirmado: 0.03 USDC") == 3
    assert texto.index("Há vagas às 14h30.") < texto.index("- bilheteria: 0.03 USDC (confirmada)")
    assert conversa.terminal.avisos == ["> "] * 4


@pytest.mark.parametrize("comando", ["sair", "SAIR", " Sair "])
def test_sair_mostra_o_resumo_final(comando: str) -> None:
    conversa = Chat([], [comando])
    assert conversa.run() == 0
    assert "Gasto confirmado: 0 USDC" in conversa.terminal.get_texto()


def test_eof_mostra_o_resumo_final_e_sai_com_zero() -> None:
    conversa = Chat([], [EOFError()])
    assert conversa.run() == 0
    assert "Disponível: 0.05 USDC" in conversa.terminal.get_texto()


def test_ctrl_c_no_prompt_mostra_o_resumo_e_sai_com_130() -> None:
    conversa = Chat([], [KeyboardInterrupt()])
    assert conversa.run() == CODIGO_DE_INTERRUPCAO
    assert "Gasto confirmado: 0 USDC" in conversa.terminal.get_texto()


def test_get_que_falha_mostra_o_aviso_sem_total() -> None:
    conversa = Chat([{"texto": "Olá."}], ["oi", "sair"])
    conversa.servicos.resumo_falha = True
    assert conversa.run() == 0
    texto = conversa.terminal.get_texto()
    assert texto.count(RESUMO_INDISPONIVEL) == 2
    assert "Gasto confirmado" not in texto
    assert "Disponível" not in texto


def test_ctrl_c_na_resposta_cancela_o_turno_mostra_o_resumo_e_volta_ao_prompt() -> None:
    conversa = Chat([{"texto": "Primeira"}, {"texto": "Segunda"}], ["oi", "de novo", "sair"])
    conversa.terminal.interromper_em = "Primeira"
    assert conversa.run() == 0
    texto = conversa.terminal.get_texto()
    assert texto.index("Resposta interrompida.") < texto.index("Gasto confirmado") < texto.index("Segunda")
    assert [mensagem["role"] for mensagem in conversa.agente.messages] == ["user", "assistant"]
    assert conversa.agente.messages[0]["content"][0].get("text") == "de novo"


@pytest.mark.parametrize(
    ("erro", "trecho"),
    [
        (
            ClientError({"Error": {"Code": "AccessDeniedException", "Message": ARN}}, "ConverseStream"),
            "não tem permissão",
        ),
        (ClientError({"Error": {"Code": "ValidationException", "Message": ARN}}, "ConverseStream"), "recusou"),
        (ClientError({"Error": {"Code": "ExpiredTokenException", "Message": ARN}}, "ConverseStream"), "Renove o login"),
        (UnauthorizedSSOTokenError(), "Renove o login"),
        (MaxTokensReachedException(ARN), "tamanho máximo"),
        (RuntimeError(ARN), "Erro inesperado na resposta (RuntimeError)"),
        (NoCredentialsError(), "sem credencial"),
        (EndpointConnectionError(endpoint_url="https://bedrock-runtime.us-east-1.amazonaws.com"), "conexão"),
    ],
)
def test_erro_do_bedrock_vira_mensagem_curta_sem_conta(erro: Exception, trecho: str) -> None:
    conversa = Chat([{"erro": erro}, {"texto": "Agora foi."}], ["oi", "de novo", "sair"])
    assert conversa.run() == 0
    texto = conversa.terminal.get_texto()
    assert trecho in texto
    assert CONTA_FICTICIA not in texto
    assert "arn:" not in texto
    assert "Agora foi." in texto
    assert [mensagem["role"] for mensagem in conversa.agente.messages] == ["user", "assistant"]


def test_erro_do_bedrock_embrulhado_pelo_strands_e_reconhecido() -> None:
    limitado = ModelThrottledException(ARN)
    embrulhado = EventLoopException(limitado)
    embrulhado.__cause__ = limitado
    mensagem = describe_erro_do_modelo(embrulhado)
    assert "limitou" in mensagem
    assert CONTA_FICTICIA not in mensagem


def test_ctrl_c_durante_a_compra_guarda_o_resultado_e_mostra_o_resumo() -> None:
    conversa = Chat([COMPRA, COMPRA, {"texto": "Vagas às 14h30."}], ["barco hoje?", "de novo", "sair"])
    responder = conversa.servicos.responder

    def responder_devagar(pedido: httpx.Request) -> httpx.Response:
        if pedido.method == "POST":
            signal.pthread_kill(threading.main_thread().ident or 0, signal.SIGINT)
            time.sleep(0.2)
        return responder(pedido)

    cliente_http = httpx.Client(transport=httpx.MockTransport(responder_devagar))
    conversa.agente = create_agente(conversa.modelo, create_ferramentas(CONFIG, cliente_http))
    assert conversa.run() == 0
    texto = conversa.terminal.get_texto()
    assert "Resposta interrompida." in texto
    assert "Vagas às 14h30." in texto
    assert len(conversa.servicos.compras) == 1
    assert texto.count("Gasto confirmado: 0.03 USDC") == 3


def test_ctrl_c_na_leitura_do_resumo_nao_derruba_o_chat(monkeypatch: pytest.MonkeyPatch) -> None:
    def interromper(*_argumentos: Any) -> None:
        raise KeyboardInterrupt

    monkeypatch.setattr(chat, "read_resumo", interromper)
    conversa = Chat([], ["sair"])
    assert conversa.run() == 0
    assert "o gasto não foi lido" in conversa.terminal.get_texto()


def test_saida_padrao_escreve_no_terminal(capsys: pytest.CaptureFixture[str]) -> None:
    write_saida("resposta")
    write_erro("erro")
    capturado = capsys.readouterr()
    assert capturado.out == "resposta"
    assert capturado.err == "erro"


@pytest.mark.parametrize("tarefa", ["xyz", TAREFA.upper(), "3f2b8c1e-4d5a-1b6c-8d7e-9f0a1b2c3d4e"])
def test_id_invalido_sai_com_dois(tarefa: str) -> None:
    terminal = TerminalFalso([])
    assert main(["--tarefa", tarefa], terminal.create()) == 2
    assert "UUID" in "".join(terminal.erros)


def test_sem_tarefa_sai_com_dois() -> None:
    with pytest.raises(SystemExit) as saida:
        main([], TerminalFalso([]).create())
    assert saida.value.code == 2


@pytest.fixture
def partida(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    registro: dict[str, Any] = {"servicos": ServicosFalsos(), "modelo": ModeloRoteiro([{"texto": "Olá, viajante."}])}
    monkeypatch.setenv("AWS_PROFILE", "x402-agente")
    for nome in ("MODEL_ID", "SELLER_URL", "BUYER_URL"):
        monkeypatch.delenv(nome, raising=False)

    def create_sessao(ambiente: Any, regiao: str) -> str:
        registro["sessao"] = (ambiente["AWS_PROFILE"], regiao)
        return "sessao"

    def check(sessao: Any, tabela: str) -> None:
        registro["credencial"] = (sessao, tabela)

    monkeypatch.setattr(chat, "create_sessao", create_sessao)
    monkeypatch.setattr(chat, "check_credencial", check)

    def create_modelo(*_argumentos: Any) -> ModeloRoteiro:
        modelo: ModeloRoteiro = registro["modelo"]
        return modelo

    monkeypatch.setattr(chat, "create_modelo", create_modelo)
    monkeypatch.setattr(chat, "create_cliente_http", registro["servicos"].create_cliente)
    return registro


def test_main_confere_a_credencial_e_conversa(partida: dict[str, Any]) -> None:
    terminal = TerminalFalso(["oi", "sair"])
    assert main(["--tarefa", f" {TAREFA} "], terminal.create()) == 0
    assert partida["sessao"] == ("x402-agente", "us-east-1")
    assert partida["credencial"] == ("sessao", NOME_DA_TABELA)
    texto = terminal.get_texto()
    assert f"Conversa da tarefa {TAREFA}" in texto
    assert "Olá, viajante." in texto
    assert str(partida["servicos"].resumos[0].url) == f"{BUYER}/tarefas/{TAREFA}"


@pytest.mark.usefixtures("partida")
def test_main_com_config_invalida_sai_com_um(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BUYER_URL", "http://exemplo.com")
    terminal = TerminalFalso([])
    assert main(["--tarefa", TAREFA], terminal.create()) == 1
    assert "BUYER_URL" in "".join(terminal.erros)


def test_main_com_credencial_recusada_sai_com_um(partida: dict[str, Any], monkeypatch: pytest.MonkeyPatch) -> None:
    def recusar(*_argumentos: Any) -> None:
        raise CredencialRecusadaError("Defina AWS_PROFILE.")

    monkeypatch.setattr(chat, "check_credencial", recusar)
    terminal = TerminalFalso([])
    assert main(["--tarefa", TAREFA], terminal.create()) == 1
    assert terminal.erros == ["Defina AWS_PROFILE.\n"]
    assert partida["servicos"].resumos == []


def test_main_com_buyer_fora_do_ar_sai_com_um_sem_chamar_o_modelo(partida: dict[str, Any]) -> None:
    partida["servicos"].resumo_falha = True
    terminal = TerminalFalso([])
    assert main(["--tarefa", TAREFA], terminal.create()) == 1
    assert "o buyer não respondeu" in "".join(terminal.erros)
    assert partida["modelo"].chamadas == []


@pytest.mark.usefixtures("partida")
def test_main_com_tarefa_inexistente_sai_com_um(monkeypatch: pytest.MonkeyPatch) -> None:
    exemplo = EXEMPLOS["tarefa_inexistente"]
    corpo = json.dumps(exemplo["corpo"]).encode()
    transporte = httpx.MockTransport(lambda _pedido: build_resposta(exemplo["status"], corpo))
    monkeypatch.setattr(chat, "create_cliente_http", lambda: httpx.Client(transport=transporte))
    terminal = TerminalFalso([])
    assert main(["--tarefa", TAREFA], terminal.create()) == 1
    assert exemplo["corpo"]["erro"]["mensagem"] in "".join(terminal.erros)


@pytest.mark.usefixtures("partida")
@pytest.mark.parametrize("etapa", ["check_credencial", "read_resumo"])
def test_ctrl_c_na_partida_sai_com_130(monkeypatch: pytest.MonkeyPatch, etapa: str) -> None:
    def interromper(*_argumentos: Any) -> None:
        raise KeyboardInterrupt

    monkeypatch.setattr(chat, etapa, interromper)
    assert main(["--tarefa", TAREFA], TerminalFalso([]).create()) == CODIGO_DE_INTERRUPCAO


def test_cliente_http_padrao_nao_segue_redirecionamento() -> None:
    with chat.create_cliente_http() as cliente:
        assert isinstance(cliente, httpx.Client)
        assert cliente.follow_redirects is False
