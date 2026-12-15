import hashlib
import json
from typing import Any

import boto3
import httpx
import pytest
from botocore.exceptions import BotoCoreError

from agente.buyer import (
    PRAZO_TOTAL_SEGUNDOS,
    TAMANHO_MAXIMO_BYTES,
    BuyerIndisponivelError,
    BuyerNaoAlcancadoError,
    ClienteDoBuyer,
    CompraConcluida,
    CompraIncertaError,
    Recusa,
    ResumoDaTarefa,
    create_assinador_sigv4,
)
from tests.apoio import build_resposta, create_cliente, read_contrato

BUYER = "http://127.0.0.1:3001"
CONTRATO = read_contrato("compras.json")
EXEMPLOS = {exemplo["nome"]: exemplo for exemplo in CONTRATO["exemplos"]}


def create_cliente_do_exemplo(exemplo: dict[str, Any]) -> tuple[ClienteDoBuyer, list[httpx.Request]]:
    pedidos: list[httpx.Request] = []

    def responder(pedido: httpx.Request) -> httpx.Response:
        pedidos.append(pedido)
        resposta = exemplo["resposta"]
        return build_resposta(resposta["status"], json.dumps(resposta["corpo"]).encode())

    return ClienteDoBuyer(BUYER, create_cliente(responder)), pedidos


@pytest.mark.parametrize("nome", [nome for nome, e in EXEMPLOS.items() if e["pedido"]["metodo"] == "POST"])
def test_envia_o_pedido_do_contrato_e_le_a_resposta(nome: str) -> None:
    exemplo = EXEMPLOS[nome]
    cliente, pedidos = create_cliente_do_exemplo(exemplo)
    tarefa_id = exemplo["pedido"]["caminho"].split("/")[2]
    corpo = exemplo["pedido"]["corpo"]
    resultado = cliente.buy_informacao(tarefa_id, corpo["rota"], corpo["consulta"])
    [pedido] = pedidos
    assert pedido.method == "POST"
    assert str(pedido.url) == f"{BUYER}{exemplo['pedido']['caminho']}"
    assert pedido.headers["content-type"] == "application/json"
    assert "origin" not in pedido.headers
    assert json.loads(pedido.content) == corpo
    esperado = exemplo["resposta"]["corpo"]
    if exemplo["resposta"]["status"] == 200:
        assert isinstance(resultado, CompraConcluida)
        assert resultado.model_dump(by_alias=True, exclude_none=True) == esperado
    else:
        assert isinstance(resultado, Recusa)
        assert resultado.model_dump(by_alias=True, exclude_none=True) == esperado


def test_le_o_resumo_da_tarefa_do_contrato() -> None:
    exemplo = EXEMPLOS["resumo_da_tarefa"]
    cliente, pedidos = create_cliente_do_exemplo(exemplo)
    resumo = cliente.get_resumo(CONTRATO["tarefaId"])
    assert pedidos[0].method == "GET"
    assert isinstance(resumo, ResumoDaTarefa)
    assert resumo.model_dump(by_alias=True, exclude_none=True) == exemplo["resposta"]["corpo"]


def test_le_a_recusa_do_resumo() -> None:
    cliente, _ = create_cliente_do_exemplo(EXEMPLOS["tarefa_inexistente"])
    resumo = cliente.get_resumo(CONTRATO["tarefaId"])
    assert isinstance(resumo, Recusa)
    assert resumo.erro.motivo == "tarefa_inexistente"


def test_cobre_todos_os_exemplos_do_contrato() -> None:
    assert set(EXEMPLOS) == {
        "compra_confirmada",
        "saldo_insuficiente",
        "resumo_da_tarefa",
        "tarefa_inexistente",
        "pedido_invalido",
        "consulta_recusada",
        "falha_apos_pagamento",
        "oferta_recusada",
    }


def call_com(resposta: httpx.Response) -> CompraConcluida | Recusa:
    cliente = ClienteDoBuyer(BUYER, create_cliente(lambda _pedido: resposta))
    return cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-12-21"})


@pytest.mark.parametrize(
    ("resposta", "mensagem"),
    [
        (build_resposta(405, b""), "O buyer respondeu fora do contrato."),
        (build_resposta(200, b"<html>"), "O buyer respondeu fora do contrato."),
        (build_resposta(200, json.dumps({"estado": "confirmada"}).encode()), "O buyer respondeu fora do contrato."),
        (build_resposta(500, b"erro"), "O buyer respondeu fora do contrato."),
        (build_resposta(302, b"", {"location": "http://169.254.169.254/"}), "O buyer respondeu fora do contrato."),
        (build_resposta(200, b"{}", {"content-encoding": "gzip"}), "O buyer respondeu fora do contrato."),
        (
            build_resposta(200, b"x" * (TAMANHO_MAXIMO_BYTES + 1)),
            "A resposta do buyer passou do tamanho máximo aceito.",
        ),
    ],
)
def test_resposta_da_compra_fora_do_contrato_e_compra_incerta(resposta: httpx.Response, mensagem: str) -> None:
    with pytest.raises(CompraIncertaError) as erro:
        call_com(resposta)
    assert str(erro.value) == mensagem


def test_nao_segue_redirecionamento_nem_repete_o_pedido() -> None:
    pedidos: list[str] = []

    def responder(pedido: httpx.Request) -> httpx.Response:
        pedidos.append(str(pedido.url))
        return build_resposta(307, b"", {"location": f"{BUYER}/outra"})

    cliente = ClienteDoBuyer(BUYER, create_cliente(responder))
    with pytest.raises(CompraIncertaError):
        cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-12-21"})
    assert pedidos == [f"{BUYER}/tarefas/{CONTRATO['tarefaId']}/compras"]


@pytest.mark.parametrize(
    ("falha", "erro_esperado"),
    [
        (httpx.ConnectError, BuyerNaoAlcancadoError),
        (httpx.ConnectTimeout, BuyerNaoAlcancadoError),
        (httpx.ReadTimeout, CompraIncertaError),
        (httpx.RemoteProtocolError, CompraIncertaError),
    ],
)
def test_separa_falha_antes_do_envio_de_falha_depois(
    falha: type[httpx.TransportError], erro_esperado: type[BuyerIndisponivelError]
) -> None:
    pedidos: list[httpx.Request] = []

    def falhar(pedido: httpx.Request) -> httpx.Response:
        pedidos.append(pedido)
        raise falha("falhou", request=pedido)

    cliente = ClienteDoBuyer(BUYER, create_cliente(falhar))
    with pytest.raises(erro_esperado) as erro:
        cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-12-21"})
    assert len(pedidos) == 1
    assert falha.__name__ not in str(erro.value)


def test_nao_repete_o_pedido_depois_de_falha_de_rede() -> None:
    pedidos: list[httpx.Request] = []

    def falhar(pedido: httpx.Request) -> httpx.Response:
        pedidos.append(pedido)
        raise httpx.ReadTimeout("sem resposta", request=pedido)

    cliente = ClienteDoBuyer(BUYER, create_cliente(falhar))
    with pytest.raises(CompraIncertaError):
        cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-12-21"})
    assert len(pedidos) == 1


class Gotejamento(httpx.SyncByteStream):
    def __init__(self, relogio: list[float]) -> None:
        self.relogio = relogio

    def __iter__(self):  # type: ignore[no-untyped-def]
        for _ in range(200):
            self.relogio[0] += 1.0
            yield b" "


def test_desiste_pelo_prazo_total() -> None:
    relogio = [0.0]
    cliente = ClienteDoBuyer(
        BUYER,
        create_cliente(lambda _pedido: httpx.Response(200, stream=Gotejamento(relogio))),
        lambda: relogio[0],
    )
    with pytest.raises(BuyerIndisponivelError, match="demorou demais"):
        cliente.get_resumo(CONTRATO["tarefaId"])
    assert relogio[0] == PRAZO_TOTAL_SEGUNDOS + 1


def test_resumo_fora_do_contrato_e_buyer_indisponivel() -> None:
    cliente = ClienteDoBuyer(BUYER, create_cliente(lambda _pedido: build_resposta(200, b'{"teto": 1}')))
    with pytest.raises(BuyerIndisponivelError, match="fora do contrato"):
        cliente.get_resumo(CONTRATO["tarefaId"])


def test_cliente_assina_automaticamente_sigv4_para_https_e_nao_assina_local(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    exemplo_compra = next(
        exemplo
        for exemplo in EXEMPLOS.values()
        if exemplo["pedido"]["metodo"] == "POST" and exemplo["resposta"]["status"] == 200
    )
    pedidos_https: list[httpx.Request] = []
    sessao = boto3.Session(
        aws_access_key_id="chave-de-teste-ficticia",
        aws_secret_access_key="segredo-de-teste-ficticio",  # noqa: S106
        aws_session_token="sessao-de-teste-ficticia",  # noqa: S106
        region_name="us-east-1",
    )
    monkeypatch.setattr(boto3, "Session", lambda **_kwargs: sessao)

    def responder_https(pedido: httpx.Request) -> httpx.Response:
        pedidos_https.append(pedido)
        return build_resposta(200, json.dumps(exemplo_compra["resposta"]["corpo"]).encode())

    cliente_https = ClienteDoBuyer(
        "https://exemplo.lambda-url.us-east-1.on.aws",
        create_cliente(responder_https),
    )
    corpo = exemplo_compra["pedido"]["corpo"]
    compra = cliente_https.buy_informacao(CONTRATO["tarefaId"], corpo["rota"], corpo["consulta"])
    assert isinstance(compra, CompraConcluida)
    [pedido] = pedidos_https
    assert pedido.headers["authorization"].startswith("AWS4-HMAC-SHA256 ")
    assert "lambda/aws4_request" in pedido.headers["authorization"]
    assert "x-amz-date" in pedido.headers
    assert pedido.headers["x-amz-content-sha256"] == hashlib.sha256(pedido.content).hexdigest()
    assert pedido.headers["x-amz-security-token"] == "sessao-de-teste-ficticia"

    cliente_local, pedidos_local = create_cliente_do_exemplo(EXEMPLOS["resumo_da_tarefa"])
    assert isinstance(cliente_local.get_resumo(CONTRATO["tarefaId"]), ResumoDaTarefa)
    assert "authorization" not in pedidos_local[0].headers
    assert "x-amz-date" not in pedidos_local[0].headers


def test_assinador_sigv4_falha_como_buyer_nao_alcancado_antes_do_envio(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sessao = boto3.Session(region_name="us-east-1")
    monkeypatch.setattr(sessao, "get_credentials", lambda: None)
    cliente = ClienteDoBuyer(
        "https://exemplo.lambda-url.us-east-1.on.aws",
        create_cliente(lambda _pedido: build_resposta(200, b"{}")),
        assinar=create_assinador_sigv4("us-east-1", sessao),
    )
    with pytest.raises(BuyerNaoAlcancadoError, match="Credenciais AWS indisponíveis"):
        cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-04-20"})

    def falhar_boto() -> None:
        raise BotoCoreError()

    monkeypatch.setattr(sessao, "get_credentials", falhar_boto)
    with pytest.raises(BuyerNaoAlcancadoError, match="Credenciais AWS indisponíveis"):
        cliente.buy_informacao(CONTRATO["tarefaId"], "agenda", {"data": "2026-04-20"})
