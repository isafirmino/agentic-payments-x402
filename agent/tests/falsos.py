import copy
import json
from collections.abc import AsyncIterator
from typing import Any

import boto3
import httpx
import pytest
from strands import ToolContext, tool
from strands.types.tools import AgentTool

from agente.config import REGIAO, Config
from tests.apoio import ModeloRoteiro, build_resposta, read_contrato

SELLER = "http://127.0.0.1:3000"
BUYER = "http://127.0.0.1:3001"
TAREFA = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e"
CONFIG = Config(regiao=REGIAO, modelo="modelo-falso", url_do_seller=SELLER, url_do_buyer=BUYER)
EXEMPLOS = {exemplo["nome"]: exemplo["resposta"] for exemplo in read_contrato("compras.json")["exemplos"]}
DADO_DA_BILHETERIA = read_contrato("dados/bilheteria.json")["dado"]
CONTA_FICTICIA = "conta-ficticia"
VARIAVEIS_DA_AWS = ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")


def create_sessao_isolada(monkeypatch: pytest.MonkeyPatch) -> boto3.Session:
    for nome in VARIAVEIS_DA_AWS:
        monkeypatch.delenv(nome, raising=False)
    monkeypatch.setenv("AWS_CONFIG_FILE", "/nao/existe/config")
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", "/nao/existe/credentials")
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    return boto3.Session(region_name="us-east-1")


class ModeloComFalha(ModeloRoteiro):
    async def stream(self, messages: Any, *args: Any, **kwargs: Any) -> AsyncIterator[dict[str, Any]]:  # type: ignore[override]
        if self.respostas and "erro" in self.respostas[0]:
            raise self.respostas.pop(0)["erro"]
        async for evento in super().stream(messages, *args, **kwargs):
            yield evento


class ServicosFalsos:
    def __init__(self) -> None:
        self.compras: list[httpx.Request] = []
        self.resumos: list[httpx.Request] = []
        self.resumo_falha = False

    def responder(self, pedido: httpx.Request) -> httpx.Response:
        if pedido.method == "POST":
            self.compras.append(pedido)
            corpo = copy.deepcopy(EXEMPLOS["compra_confirmada"]["corpo"])
            corpo["dado"] = DADO_DA_BILHETERIA
            return build_resposta(200, json.dumps(corpo).encode())
        self.resumos.append(pedido)
        if self.resumo_falha:
            raise httpx.ConnectError("conexão recusada", request=pedido)
        resumo = copy.deepcopy(EXEMPLOS["resumo_da_tarefa"]["corpo"])
        if not self.compras:
            resumo.update(disponivel="50000", gastoConfirmado="0", compras=[])
        return build_resposta(200, json.dumps(resumo).encode())

    def create_cliente(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self.responder))


def create_espia(estados: list[dict[str, Any]]) -> AgentTool:
    @tool(name="espiar_estado", context=True)
    def espiar_estado(tool_context: ToolContext) -> str:
        """Guarda o estado da invocação recebido pela ferramenta."""
        estados.append(tool_context.invocation_state)
        return "ok"

    return espiar_estado
