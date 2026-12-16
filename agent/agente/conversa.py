from collections.abc import AsyncGenerator, Callable
from contextlib import aclosing
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, cast

import boto3
import httpx
from strands import Agent
from strands.models import Model
from strands.models.bedrock import BedrockModel
from strands.types.tools import AgentTool

from agente.buyer import ClienteDoBuyer
from agente.catalogo import create_consultar_catalogo, list_lugares_do_catalogo
from agente.config import Config
from agente.etapas import Etapa, RegistroDeEtapas
from agente.ferramentas import CHAVE_DA_TAREFA, CHAVE_DO_CACHE, ComprasDaConversa, create_ferramentas_de_compra
from agente.passeio import CHAVE_DO_PASSEIO, PasseioDaConversa, create_indicar_passeio, show_cartao_do_texto
from agente.prompt import build_prompt

TEMPERATURA = 0.2


@dataclass
class Conversa:
    tarefa_id: str
    compras: ComprasDaConversa = field(default_factory=ComprasDaConversa)
    passeio: PasseioDaConversa = field(default_factory=PasseioDaConversa)


def build_estado_do_turno(conversa: Conversa) -> dict[str, Any]:
    return {CHAVE_DA_TAREFA: conversa.tarefa_id, CHAVE_DO_CACHE: conversa.compras, CHAVE_DO_PASSEIO: conversa.passeio}


def get_agora() -> datetime:
    return datetime.now(UTC)


def create_ferramentas(
    config: Config, cliente_http: httpx.Client, relogio: Callable[[], datetime] = get_agora
) -> list[AgentTool]:
    cliente_do_buyer = ClienteDoBuyer(config.url_do_buyer, cliente_http)
    return [
        create_consultar_catalogo(config.url_do_seller, cliente_http),
        *create_ferramentas_de_compra(
            cliente_do_buyer, relogio, lambda: list_lugares_do_catalogo(config.url_do_seller, cliente_http)
        ),
        create_indicar_passeio(relogio),
    ]


def create_agente(modelo: Model, ferramentas: list[AgentTool]) -> Agent:
    return Agent(model=modelo, tools=list(ferramentas), callback_handler=None)


def create_modelo(config: Config, sessao: boto3.Session) -> BedrockModel:
    return BedrockModel(model_id=config.modelo, temperature=TEMPERATURA, boto_session=sessao)


async def stream_turno(
    agente: Agent, conversa: Conversa, texto: str, relogio: Callable[[], datetime] = get_agora
) -> AsyncGenerator[str | Etapa]:
    conversa.passeio.oferta = None
    agente.system_prompt = build_prompt(relogio(), conversa.passeio.saldo_centavos)
    anteriores = list(agente.messages)
    registro = RegistroDeEtapas(conversa.compras)
    resposta = ""
    fluxo = agente.stream_async(texto, invocation_state=build_estado_do_turno(conversa))
    try:
        async with aclosing(cast(AsyncGenerator[Any], fluxo)) as eventos:
            async for evento in eventos:
                if not isinstance(evento, dict):
                    continue
                trecho = evento.get("data")
                if isinstance(trecho, str) and trecho:
                    resposta += trecho
                    yield trecho
                for etapa in registro.read_mensagem(evento.get("message")):
                    if etapa["situacao"] == "iniciada" and etapa["acao"] != "indicacao":
                        resposta = ""
                    yield etapa
        show_cartao_do_texto(conversa.passeio, conversa.compras, resposta, relogio())
    except BaseException:
        agente.messages[:] = anteriores
        raise
