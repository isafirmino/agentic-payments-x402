import asyncio
import copy
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from strands import Agent
from strands.models import Model

from agente.buyer import ClienteDoBuyer, Recusa, ResumoDaTarefa
from agente.config import REGIAO, Config
from agente.conversa import Conversa, create_agente, create_ferramentas, stream_turno
from agente.resumo import read_resumo

CONTRATO = Path(__file__).parents[2] / "contrato"
SELLER = "http://127.0.0.1:3000"
BUYER = "http://127.0.0.1:3001"


def read_contrato(nome: str) -> Any:
    return json.loads((CONTRATO / nome).read_text(encoding="utf-8"))


def build_resposta(status: int, corpo: bytes, headers: dict[str, str] | None = None) -> httpx.Response:
    return httpx.Response(status, headers=headers, stream=httpx.ByteStream(corpo))


def create_cliente(responder: Callable[[httpx.Request], httpx.Response]) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(responder), follow_redirects=True)


class ContextoFalso:
    def __init__(self, invocation_state: dict[str, Any]) -> None:
        self.invocation_state = invocation_state
        self.tool_use = {"toolUseId": "uso_1"}


class ModeloRoteiro(Model):
    def __init__(self, respostas: list[dict[str, Any]]) -> None:
        self.respostas = list(respostas)
        self.chamadas: list[list[dict[str, Any]]] = []
        self.vistos: list[str] = []
        self.contador = 0

    def update_config(self, **model_config: Any) -> None:
        return None

    def get_config(self) -> dict[str, Any]:
        return {}

    async def structured_output(self, *args: Any, **kwargs: Any) -> AsyncGenerator[dict[str, Any], None]:
        raise NotImplementedError
        yield {}

    async def stream(self, messages: Any, *args: Any, **kwargs: Any) -> AsyncIterator[dict[str, Any]]:  # type: ignore[override]
        self.chamadas.append(copy.deepcopy(messages))
        especificacoes = args[0] if len(args) > 0 else kwargs.get("tool_specs")
        prompt = args[1] if len(args) > 1 else kwargs.get("system_prompt")
        vistos = [messages, especificacoes, prompt]
        self.vistos.append(json.dumps(vistos, ensure_ascii=False, default=str))
        resposta = self.respostas.pop(0)
        yield {"messageStart": {"role": "assistant"}}
        if "ferramenta" in resposta:
            self.contador += 1
            if "texto" in resposta:
                yield {"contentBlockStart": {"start": {}}}
                yield {"contentBlockDelta": {"delta": {"text": resposta["texto"]}}}
                yield {"contentBlockStop": {}}
            yield {
                "contentBlockStart": {
                    "start": {"toolUse": {"name": resposta["ferramenta"], "toolUseId": f"uso_{self.contador}"}}
                }
            }
            yield {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(resposta["argumentos"])}}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "tool_use"}}
        else:
            yield {"contentBlockStart": {"start": {}}}
            yield {"contentBlockDelta": {"delta": {"text": resposta["texto"]}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "end_turn"}}
        yield {
            "metadata": {"usage": {"inputTokens": 0, "outputTokens": 0, "totalTokens": 0}, "metrics": {"latencyMs": 0}}
        }


class SellerFalso:
    def __init__(self, catalogo: Any) -> None:
        self.catalogo = catalogo
        self.pedidos: list[httpx.Request] = []

    def responder(self, pedido: httpx.Request) -> httpx.Response:
        self.pedidos.append(pedido)
        if pedido.method == "GET" and pedido.url.path == "/catalogo":
            return build_resposta(200, json.dumps(self.catalogo, ensure_ascii=False).encode())
        return build_resposta(404, b"{}")


class BuyerDoRoteiro:
    def __init__(self, teto: int = 50_000) -> None:
        self.teto = teto
        self.respostas: dict[str, list[tuple[int, Any]]] = {}
        self.pedidos: list[httpx.Request] = []
        self.compras: list[dict[str, Any]] = []

    def queue_resposta(self, rota: str, status: int, corpo: Any) -> None:
        self.respostas.setdefault(rota, []).append((status, corpo))

    def responder(self, pedido: httpx.Request) -> httpx.Response:
        self.pedidos.append(pedido)
        if pedido.method == "GET":
            return build_resposta(200, json.dumps(self.build_resumo(pedido.url.path.split("/")[-1])).encode())
        rota = json.loads(pedido.content)["rota"]
        status, corpo = self.respostas[rota].pop(0)
        if status == httpx.codes.OK:
            compra = {campo: corpo[campo] for campo in ("reservaId", "valor", "estado", "hash")}
            self.compras.append({**compra, "rota": rota, "criadaEm": "2026-12-14T15:00:00.000Z"})
        return build_resposta(status, json.dumps(corpo, ensure_ascii=False).encode())

    def build_resumo(self, tarefa_id: str) -> dict[str, Any]:
        gasto = sum(int(compra["valor"]) for compra in self.compras)
        return {
            "tarefaId": tarefa_id,
            "teto": str(self.teto),
            "disponivel": str(self.teto - gasto),
            "reservado": "0",
            "gastoConfirmado": str(gasto),
            "compras": self.compras,
            "avisos": [],
        }

    def list_compras(self) -> list[tuple[str, str, Any]]:
        return [
            (pedido.method, str(pedido.url), json.loads(pedido.content))
            for pedido in self.pedidos
            if pedido.method != "GET"
        ]


def create_agente_de_teste(modelo: Model, seller: SellerFalso, buyer: BuyerDoRoteiro, agora: datetime) -> Agent:
    def responder(pedido: httpx.Request) -> httpx.Response:
        servico = seller if str(pedido.url).startswith(SELLER) else buyer
        return servico.responder(pedido)

    config = Config(regiao=REGIAO, modelo="modelo-falso", url_do_seller=SELLER, url_do_buyer=BUYER)
    return create_agente(modelo, create_ferramentas(config, create_cliente(responder), lambda: agora))


def run_conversa(
    agente: Agent, buyer: BuyerDoRoteiro, tarefa_id: str, textos: list[str], agora: datetime
) -> list[ResumoDaTarefa | Recusa | None]:
    conversa = Conversa(tarefa_id)
    cliente = ClienteDoBuyer(BUYER, create_cliente(buyer.responder))
    resumos = []

    async def run(texto: str) -> None:
        async for _trecho in stream_turno(agente, conversa, texto, lambda: agora):
            pass

    for texto in textos:
        asyncio.run(run(texto))
        resumos.append(read_resumo(cliente, tarefa_id))
    return resumos


def list_resultados_das_ferramentas(modelo: ModeloRoteiro) -> list[tuple[str, dict[str, Any]]]:
    mensagens = modelo.chamadas[-1]
    nomes = {
        bloco["toolUse"]["toolUseId"]: bloco["toolUse"]["name"]
        for mensagem in mensagens
        for bloco in mensagem["content"]
        if "toolUse" in bloco
    }
    return [
        (nomes[bloco["toolResult"]["toolUseId"]], json.loads(bloco["toolResult"]["content"][0]["text"]))
        for mensagem in mensagens
        for bloco in mensagem["content"]
        if "toolResult" in bloco
    ]
