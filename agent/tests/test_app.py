import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator, Mapping
from contextlib import aclosing
from typing import Any, Protocol, cast

import httpx
import pytest
from bedrock_agentcore.runtime import BedrockAgentCoreApp
from starlette.testclient import TestClient
from strands import Agent

from agente.app import TAMANHO_MAXIMO_DA_PERGUNTA, Sessao, create_app, main, stream_resposta
from agente.buyer import ClienteDoBuyer
from agente.config import load_config
from agente.conversa import Conversa
from tests.apoio import ModeloRoteiro, build_resposta, create_cliente, read_contrato

TAREFA = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e"
OUTRA_TAREFA = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
CABECALHO_DA_SESSAO = "X-Amzn-Bedrock-AgentCore-Runtime-Session-Id"
SESSAO = "sessao-de-teste-0000000000000000000001"
EXEMPLOS = {exemplo["nome"]: exemplo["resposta"] for exemplo in read_contrato("compras.json")["exemplos"]}
BILHETERIA = read_contrato("dados/bilheteria.json")["dado"]
COMPRA_DA_BILHETERIA = {"ferramenta": "comprar_bilheteria", "argumentos": {"tipo": "barco", "pessoas": 4}}


class RespostaDoApp(Protocol):
    @property
    def status_code(self) -> int: ...

    @property
    def text(self) -> str: ...

    @property
    def headers(self) -> Mapping[str, str]: ...

    def json(self) -> Any: ...


class BuyerFalso:
    def __init__(self) -> None:
        self.compras: list[httpx.Request] = []
        self.status_do_resumo = 200

    def responder(self, pedido: httpx.Request) -> httpx.Response:
        if pedido.method == "GET":
            if self.status_do_resumo != 200:
                return build_resposta(self.status_do_resumo, b"")
            resumo = EXEMPLOS["resumo_da_tarefa"]
            return build_resposta(resumo["status"], json.dumps(resumo["corpo"]).encode())
        self.compras.append(pedido)
        corpo = dict(EXEMPLOS["compra_confirmada"]["corpo"])
        corpo["dado"] = BILHETERIA
        return build_resposta(200, json.dumps(corpo).encode())


class Ambiente:
    def __init__(self, roteiros: list[list[dict[str, Any]] | ModeloRoteiro], limite_de_sessoes: int = 100) -> None:
        self.buyer = BuyerFalso()
        self.roteiros = list(roteiros)
        self.modelos: list[ModeloRoteiro] = []
        self.app = create_app(
            load_config({}),
            self.create_modelo,
            create_cliente(self.buyer.responder),
            limite_de_sessoes,
        )
        self.cliente = TestClient(self.app)

    def create_modelo(self) -> ModeloRoteiro:
        roteiro = self.roteiros.pop(0)
        modelo = roteiro if isinstance(roteiro, ModeloRoteiro) else ModeloRoteiro(roteiro)
        self.modelos.append(modelo)
        return modelo

    def invoke(self, corpo: Any, sessao: str | None = SESSAO) -> RespostaDoApp:
        cabecalhos = {CABECALHO_DA_SESSAO: sessao} if sessao is not None else {}
        return self.cliente.post("/invocations", json=corpo, headers=cabecalhos)


def create_cliente_do_buyer() -> ClienteDoBuyer:
    return ClienteDoBuyer("http://127.0.0.1:3001", create_cliente(BuyerFalso().responder))


def build_pedido(pergunta: str = "Somos 4, barco hoje?", tarefa: str = TAREFA) -> dict[str, Any]:
    return {"tarefaId": tarefa, "pergunta": pergunta}


def read_eventos(resposta: RespostaDoApp) -> list[Any]:
    *eventos, ultimo = read_fluxo(resposta)
    assert list(ultimo) == ["resumo"]
    return eventos


def read_fluxo(resposta: RespostaDoApp) -> list[Any]:
    assert resposta.status_code == 200
    assert resposta.headers["content-type"].startswith("text/event-stream")
    return [json.loads(linha.removeprefix("data: ")) for linha in resposta.text.splitlines() if linha]


def get_tipo_do_erro(resposta: RespostaDoApp) -> str:
    tipo: str = resposta.json()["erro"]["tipo"]
    return tipo


def test_responde_ao_ping() -> None:
    ambiente = Ambiente([])
    resposta = ambiente.cliente.get("/ping")
    assert resposta.status_code == 200
    assert resposta.json()["status"] == "Healthy"


@pytest.mark.parametrize(
    "corpo",
    [
        [],
        "pergunta",
        {},
        {"pergunta": "Oi"},
        {"tarefaId": TAREFA},
        {"tarefaId": TAREFA.upper(), "pergunta": "Oi"},
        {"tarefaId": "3f2b8c1e-4d5a-1b6c-8d7e-9f0a1b2c3d4e", "pergunta": "Oi"},
        {"tarefaId": f"{TAREFA}\n", "pergunta": "Oi"},
        {"tarefaId": 1, "pergunta": "Oi"},
        {"tarefaId": TAREFA, "pergunta": ""},
        {"tarefaId": TAREFA, "pergunta": "   \n "},
        {"tarefaId": TAREFA, "pergunta": "a" * (TAMANHO_MAXIMO_DA_PERGUNTA + 1)},
        {"tarefaId": TAREFA, "pergunta": ["Oi"]},
        {"tarefaId": TAREFA, "pergunta": "Oi", "teto": "1000000"},
        {"tarefa_id": TAREFA, "pergunta": "Oi"},
    ],
)
def test_recusa_pedido_invalido_sem_criar_sessao(corpo: Any) -> None:
    ambiente = Ambiente([])
    resposta = ambiente.invoke(corpo)
    assert resposta.status_code == 400
    assert get_tipo_do_erro(resposta) == "pedido_invalido"
    assert "tarefaId" in resposta.json()["erro"]["mensagem"]
    assert ambiente.modelos == []
    assert ambiente.buyer.compras == []


@pytest.mark.parametrize("sessao", [None, "", "s" * 257])
def test_recusa_invocacao_sem_sessao(sessao: str | None) -> None:
    ambiente = Ambiente([])
    resposta = ambiente.invoke(build_pedido(), sessao=sessao)
    assert resposta.status_code == 400
    assert get_tipo_do_erro(resposta) == "sem_sessao"
    assert ambiente.modelos == []


def test_aceita_pergunta_no_limite_de_tamanho() -> None:
    ambiente = Ambiente([[{"texto": "Ok."}]])
    eventos = read_eventos(ambiente.invoke(build_pedido("a" * TAMANHO_MAXIMO_DA_PERGUNTA)))
    assert eventos == ["Ok."]


def test_reaproveita_a_conversa_da_sessao_e_nao_paga_de_novo() -> None:
    ambiente = Ambiente(
        [
            [
                COMPRA_DA_BILHETERIA,
                {"texto": "Há vagas às 15h."},
                COMPRA_DA_BILHETERIA,
                {"texto": "Continuam as vagas às 15h."},
            ]
        ]
    )
    primeiro = read_eventos(ambiente.invoke(build_pedido()))
    segundo = read_eventos(ambiente.invoke(build_pedido("E agora?")))
    assert primeiro[-1] == "Há vagas às 15h."
    assert segundo[-1] == "Continuam as vagas às 15h."
    assert [evento["etapa"]["situacao"] for evento in primeiro[:-1]] == ["iniciada", "paga"]
    assert [evento["etapa"]["situacao"] for evento in segundo[:-1]] == ["iniciada", "repetida"]
    assert len(ambiente.buyer.compras) == 1
    assert str(ambiente.buyer.compras[0].url) == f"http://127.0.0.1:3001/tarefas/{TAREFA}/compras"
    assert len(ambiente.modelos) == 1
    repetida = json.loads(ambiente.modelos[0].chamadas[3][-1]["content"][0]["toolResult"]["content"][0]["text"])
    assert "repetida" in repetida


def test_envia_o_resumo_do_buyer_no_fim_do_turno() -> None:
    ambiente = Ambiente([[COMPRA_DA_BILHETERIA, {"texto": "Há vagas às 15h."}]])
    fluxo = read_fluxo(ambiente.invoke(build_pedido()))
    assert fluxo[-1] == {"resumo": EXEMPLOS["resumo_da_tarefa"]["corpo"]}


def test_envia_o_resumo_tambem_quando_o_turno_falha() -> None:
    ambiente = Ambiente([ModeloQueFalhaUmaVez([])])
    fluxo = read_fluxo(ambiente.invoke(build_pedido()))
    assert fluxo[0]["erro"]["tipo"] == "falha_no_turno"
    assert fluxo[-1] == {"resumo": EXEMPLOS["resumo_da_tarefa"]["corpo"]}


def test_resumo_vem_nulo_quando_o_buyer_nao_responde() -> None:
    ambiente = Ambiente([[{"texto": "Oi."}]])
    ambiente.buyer.status_do_resumo = 503
    assert read_fluxo(ambiente.invoke(build_pedido())) == ["Oi.", {"resumo": None}]


def test_falha_ao_criar_a_conversa_vira_erro_tipado() -> None:
    ambiente = Ambiente([])
    resposta = ambiente.invoke(build_pedido())
    assert resposta.status_code == 500
    assert get_tipo_do_erro(resposta) == "indisponivel"


def test_nao_descarta_a_sessao_que_esta_respondendo(monkeypatch: pytest.MonkeyPatch) -> None:
    criadas: list[Sessao] = []

    def create_sessao_registrada(conversa: Conversa, agente: Agent) -> Sessao:
        sessao = Sessao(conversa, agente)
        criadas.append(sessao)
        return sessao

    ambiente = Ambiente([[{"texto": "a1"}, {"texto": "a2"}], [{"texto": "b1"}]], limite_de_sessoes=1)
    monkeypatch.setattr("agente.app.Sessao", create_sessao_registrada)
    read_eventos(ambiente.invoke(build_pedido(), sessao="a"))
    criadas[0].ocupada = True
    read_eventos(ambiente.invoke(build_pedido(), sessao="b"))
    criadas[0].ocupada = False
    assert read_eventos(ambiente.invoke(build_pedido(), sessao="a")) == ["a2"]
    assert len(criadas) == 2


def join_textos(eventos: list[Any]) -> list[Any]:
    juntos: list[Any] = []
    for evento in eventos:
        if isinstance(evento, str) and juntos and isinstance(juntos[-1], str):
            juntos[-1] += evento
        else:
            juntos.append(evento)
    return juntos


@pytest.mark.parametrize("nome", ["turno_com_compra", "turno_com_oferta", "falha_no_turno", "buyer_sem_resposta"])
def test_responde_como_o_contrato_da_invocacao(nome: str, monkeypatch: pytest.MonkeyPatch) -> None:
    exemplo = next(item for item in read_contrato("agente.json")["exemplos"] if item["nome"] == nome)
    sessao = {
        "atracao": "barco-baia",
        "nome": "Passeio de barco pela baía",
        "data": "2026-12-14",
        "horario": "16:00",
        "vagas": 8,
        "precoPorPessoaCentavos": 13200,
    }
    monkeypatch.setattr("agente.passeio.find_sessao", lambda *_: sessao)
    cartao = {
        "ferramenta": "indicar_passeio",
        "argumentos": {"atracao": "barco-baia", "horario": "16:00", "pessoas": 4},
    }
    roteiros: dict[str, list[dict[str, Any]] | ModeloRoteiro] = {
        "turno_com_oferta": [COMPRA_DA_BILHETERIA, cartao, {"texto": "Recomendo o barco das 16:00."}],
        "turno_com_compra": [COMPRA_DA_BILHETERIA, {"texto": "Há vagas às 15h."}],
        "falha_no_turno": ModeloQueFalhaUmaVez([]),
        "buyer_sem_resposta": [{"texto": "Oi!"}],
    }
    ambiente = Ambiente([roteiros[nome]])
    if nome == "buyer_sem_resposta":
        ambiente.buyer.status_do_resumo = 503
    resposta = ambiente.invoke(exemplo["pedido"]["corpo"], sessao=exemplo["pedido"]["sessao"])
    assert resposta.status_code == exemplo["resposta"]["status"]
    assert join_textos(read_fluxo(resposta)) == exemplo["resposta"]["eventos"]


def test_falha_ao_abrir_a_conversa_segue_o_contrato() -> None:
    exemplo = next(item for item in read_contrato("agente.json")["exemplos"] if item["nome"] == "agente_indisponivel")
    resposta = Ambiente([]).invoke(exemplo["pedido"]["corpo"], sessao=exemplo["pedido"]["sessao"])
    assert resposta.status_code == exemplo["resposta"]["status"]
    assert resposta.json() == exemplo["resposta"]["corpo"]


def test_sessoes_diferentes_tem_conversas_separadas() -> None:
    ambiente = Ambiente(
        [
            [COMPRA_DA_BILHETERIA, {"texto": "Primeira."}],
            [COMPRA_DA_BILHETERIA, {"texto": "Segunda."}],
        ]
    )
    read_eventos(ambiente.invoke(build_pedido(), sessao="sessao-a"))
    read_eventos(ambiente.invoke(build_pedido(), sessao="sessao-b"))
    assert len(ambiente.buyer.compras) == 2
    assert len(ambiente.modelos) == 2


def test_recusa_outra_tarefa_na_mesma_sessao() -> None:
    ambiente = Ambiente([[{"texto": "Oi."}, {"texto": "De novo."}]])
    read_eventos(ambiente.invoke(build_pedido()))
    resposta = ambiente.invoke(build_pedido(tarefa=OUTRA_TAREFA))
    assert resposta.status_code == 409
    assert get_tipo_do_erro(resposta) == "tarefa_diferente"
    assert len(ambiente.modelos[0].chamadas) == 1
    assert read_eventos(ambiente.invoke(build_pedido())) == ["De novo."]


def test_descarta_a_sessao_usada_ha_mais_tempo_ao_passar_do_limite() -> None:
    ambiente = Ambiente(
        [[{"texto": "a1"}, {"texto": "a2"}], [{"texto": "b1"}], [{"texto": "c1"}], [{"texto": "b2"}]],
        limite_de_sessoes=2,
    )
    read_eventos(ambiente.invoke(build_pedido(), sessao="a"))
    read_eventos(ambiente.invoke(build_pedido(), sessao="b"))
    assert read_eventos(ambiente.invoke(build_pedido(), sessao="a")) == ["a2"]
    read_eventos(ambiente.invoke(build_pedido(), sessao="c"))
    assert len(ambiente.modelos) == 3
    resposta = ambiente.invoke(build_pedido(tarefa=OUTRA_TAREFA), sessao="b")
    assert read_eventos(resposta) == ["b2"]
    assert len(ambiente.modelos) == 4


class ModeloQueFalhaUmaVez(ModeloRoteiro):
    async def stream(self, messages: Any, *args: Any, **kwargs: Any) -> AsyncIterator[dict[str, Any]]:  # type: ignore[override]
        if not self.chamadas:
            self.chamadas.append([])
            raise RuntimeError("segredo interno")
        async for evento in super().stream(messages, *args, **kwargs):
            yield evento


def test_falha_no_turno_vira_erro_tipado_e_libera_a_sessao() -> None:
    ambiente = Ambiente([ModeloQueFalhaUmaVez([{"texto": "Voltei."}])])
    eventos = read_eventos(ambiente.invoke(build_pedido()))
    assert eventos == [
        {
            "erro": {
                "tipo": "falha_no_turno",
                "mensagem": "Não foi possível concluir a resposta. Confira no resumo se houve compra.",
            }
        }
    ]
    assert "segredo" not in json.dumps(eventos)
    assert read_eventos(ambiente.invoke(build_pedido("De novo?"))) == ["Voltei."]


def test_recusa_turno_simultaneo_na_mesma_sessao() -> None:
    sessao = Sessao(Conversa(TAREFA), Agent(model=ModeloRoteiro([]), callback_handler=None), ocupada=True)

    async def collect() -> list[Any]:
        return [trecho async for trecho in stream_resposta(sessao, "Oi", create_cliente_do_buyer())]

    eventos = asyncio.run(collect())
    exemplos = {item["nome"]: item["resposta"] for item in read_contrato("agente.json")["exemplos"]}
    assert eventos == exemplos["turno_em_andamento"]["eventos"]
    assert sessao.ocupada


@pytest.mark.parametrize("cabecalho", [{"Origin": "http://127.0.0.1:8080"}, {"Sec-Fetch-Site": "same-origin"}])
def test_recusa_pedido_de_navegador(cabecalho: dict[str, str]) -> None:
    ambiente = Ambiente([])
    resposta: RespostaDoApp = ambiente.cliente.post(
        "/invocations", json=build_pedido(), headers={CABECALHO_DA_SESSAO: SESSAO, **cabecalho}
    )
    assert resposta.status_code == 403
    assert get_tipo_do_erro(resposta) == "origem_recusada"
    assert ambiente.modelos == []


def test_fechar_o_fluxo_no_meio_libera_a_sessao_e_limpa_o_historico() -> None:
    sessao = Sessao(Conversa(TAREFA), Agent(model=ModeloRoteiro([{"texto": "Oi."}]), callback_handler=None))

    async def desconectar() -> None:
        async with aclosing(
            cast(AsyncGenerator[Any], stream_resposta(sessao, "Oi", create_cliente_do_buyer()))
        ) as trechos:
            async for _trecho in trechos:
                break

    asyncio.run(desconectar())
    assert not sessao.ocupada
    assert sessao.agente.messages == []


@pytest.mark.parametrize(("ambiente", "esperado"), [({}, None), ({"APP_HOST": "127.0.0.1"}, "127.0.0.1")])
def test_main_monta_o_app_pelo_ambiente_e_sobe_o_servidor(
    monkeypatch: pytest.MonkeyPatch, ambiente: dict[str, str], esperado: str | None
) -> None:
    hosts: list[str | None] = []
    monkeypatch.delenv("APP_HOST", raising=False)
    for nome, valor in {"BUYER_URL": "http://127.0.0.1:3999", **ambiente}.items():
        monkeypatch.setenv(nome, valor)
    monkeypatch.setattr(BedrockAgentCoreApp, "run", lambda _app, host: hosts.append(host))
    main()
    assert hosts == [esperado]


def test_cartao_do_passeio_sai_como_oferta_com_o_saldo_da_api(monkeypatch: pytest.MonkeyPatch) -> None:
    oferta = {"atracao": "barco-baia", "horario": "16:00"}
    monkeypatch.setattr(
        "agente.passeio.find_sessao", lambda *_: {**oferta, "vagas": 8, "precoPorPessoaCentavos": 13200}
    )
    cartao = {"ferramenta": "indicar_passeio", "argumentos": {**oferta, "pessoas": 4}}
    ambiente = Ambiente([[cartao, {"texto": "Toque em Reservar."}, {"texto": "De nada."}, cartao, {"texto": "Sem."}]])
    eventos = read_eventos(ambiente.invoke({**build_pedido(), "saldoCentavos": 52_800}))
    assert [evento for evento in eventos if "etapa" not in evento] == [
        "Toque em Reservar.",
        {"oferta": {**oferta, "vagas": 8, "precoPorPessoaCentavos": 13200, "pessoas": 4}},
    ]
    assert read_eventos(ambiente.invoke({**build_pedido(), "saldoCentavos": 52_800})) == ["De nada."]
    assert read_eventos(ambiente.invoke({**build_pedido(), "saldoCentavos": 100}))[-1] == "Sem."


@pytest.mark.parametrize("saldo", [-1, "1000", 1.5, True])
def test_recusa_saldo_invalido(saldo: Any) -> None:
    ambiente = Ambiente([])
    assert ambiente.invoke({**build_pedido(), "saldoCentavos": saldo}).status_code == 400
