import copy
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
from strands.models import Model

CONTRATO = Path(__file__).parents[2] / "contrato"


def read_contrato(nome: str) -> Any:
    return json.loads((CONTRATO / nome).read_text(encoding="utf-8"))


def build_resposta(status: int, corpo: bytes, headers: dict[str, str] | None = None) -> httpx.Response:
    return httpx.Response(status, headers=headers, stream=httpx.ByteStream(corpo))


def create_cliente(responder: Callable[[httpx.Request], httpx.Response]) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(responder), follow_redirects=True)


class ContextoFalso:
    def __init__(self, invocation_state: dict[str, Any]) -> None:
        self.invocation_state = invocation_state


class ModeloRoteiro(Model):
    def __init__(self, respostas: list[dict[str, Any]]) -> None:
        self.respostas = list(respostas)
        self.chamadas: list[list[dict[str, Any]]] = []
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
        resposta = self.respostas.pop(0)
        yield {"messageStart": {"role": "assistant"}}
        if "ferramenta" in resposta:
            self.contador += 1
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
