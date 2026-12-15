import asyncio
import logging
import os
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from contextlib import aclosing
from dataclasses import dataclass
from typing import Annotated, Any, Literal

import boto3
import httpx
from bedrock_agentcore.runtime import BedrockAgentCoreApp, RequestContext
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from starlette.middleware import Middleware
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send
from strands import Agent
from strands.models import Model

from agente.buyer import ClienteDoBuyer, ResumoDaTarefa
from agente.config import Config, load_config
from agente.conversa import Conversa, create_agente, create_ferramentas, create_modelo, stream_turno
from agente.ferramentas import UUID
from agente.resumo import read_resumo

logger = logging.getLogger(__name__)

LIMITE_DE_SESSOES = 100
TAMANHO_MAXIMO_DA_PERGUNTA = 2000
TAMANHO_MAXIMO_DA_SESSAO = 256
SALDO_MAXIMO_EM_CENTAVOS = 1_000_000_000
CABECALHOS_DE_NAVEGADOR = frozenset({b"origin", b"sec-fetch-site"})

TipoDeErroDoApp = Literal[
    "pedido_invalido",
    "sem_sessao",
    "tarefa_diferente",
    "turno_em_andamento",
    "falha_no_turno",
    "origem_recusada",
    "indisponivel",
]
Trecho = str | dict[str, Any]


class PedidoDoTurno(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    tarefa_id: Annotated[str, StringConstraints(pattern=UUID.pattern)] = Field(alias="tarefaId")
    pergunta: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=TAMANHO_MAXIMO_DA_PERGUNTA)
    ]
    saldo_centavos: Annotated[int, Field(ge=0, le=SALDO_MAXIMO_EM_CENTAVOS)] | None = Field(
        default=None, alias="saldoCentavos"
    )


@dataclass
class Sessao:
    conversa: Conversa
    agente: Agent
    ocupada: bool = False


def build_erro_do_app(tipo: TipoDeErroDoApp, mensagem: str) -> dict[str, Any]:
    return {"erro": {"tipo": tipo, "mensagem": mensagem}}


def build_resposta_de_erro(status: int, tipo: TipoDeErroDoApp, mensagem: str) -> JSONResponse:
    return JSONResponse(build_erro_do_app(tipo, mensagem), status_code=status)


class RecusaDeNavegador:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "lifespan" and any(nome in CABECALHOS_DE_NAVEGADOR for nome, _ in scope["headers"]):
            resposta = build_resposta_de_erro(403, "origem_recusada", "Este serviço não atende navegadores.")
            await resposta(scope, receive, send)
            return
        await self.app(scope, receive, send)


async def build_evento_de_resumo(cliente: ClienteDoBuyer, tarefa_id: str) -> dict[str, Any]:
    resultado = await asyncio.to_thread(read_resumo, cliente, tarefa_id)
    if not isinstance(resultado, ResumoDaTarefa):
        return {"resumo": None}
    return {"resumo": resultado.model_dump(by_alias=True, exclude_none=True)}


async def stream_resposta(
    sessao: Sessao, pergunta: str, cliente: ClienteDoBuyer, saldo_centavos: int | None = None
) -> AsyncIterator[Trecho]:
    if sessao.ocupada:
        yield build_erro_do_app(
            "turno_em_andamento", "Esta conversa já está respondendo a outra pergunta. Espere a resposta."
        )
        return
    sessao.ocupada = True
    sessao.conversa.passeio.saldo_centavos = saldo_centavos
    try:
        try:
            async with aclosing(stream_turno(sessao.agente, sessao.conversa, pergunta)) as trechos:
                async for trecho in trechos:
                    yield trecho if isinstance(trecho, str) else {"etapa": trecho}
            if sessao.conversa.passeio.oferta is not None:
                yield {"oferta": sessao.conversa.passeio.oferta}
        except Exception as erro:
            logger.warning("turno interrompido: %s", type(erro).__name__)
            yield build_erro_do_app(
                "falha_no_turno", "Não foi possível concluir a resposta. Confira no resumo se houve compra."
            )
        yield await build_evento_de_resumo(cliente, sessao.conversa.tarefa_id)
    finally:
        sessao.ocupada = False


def create_app(
    config: Config,
    criar_modelo: Callable[[], Model],
    cliente_http: httpx.Client,
    limite_de_sessoes: int = LIMITE_DE_SESSOES,
) -> BedrockAgentCoreApp:
    app = BedrockAgentCoreApp(middleware=[Middleware(RecusaDeNavegador)])
    ferramentas = create_ferramentas(config, cliente_http)
    cliente_do_buyer = ClienteDoBuyer(config.url_do_buyer, cliente_http)
    sessoes: OrderedDict[str, Sessao] = OrderedDict()

    def find_sessao(sessao_id: str, tarefa_id: str) -> Sessao | None:
        sessao = sessoes.get(sessao_id)
        if sessao is not None:
            if sessao.conversa.tarefa_id != tarefa_id:
                return None
            sessoes.move_to_end(sessao_id)
            return sessao
        sessao = Sessao(Conversa(tarefa_id), create_agente(criar_modelo(), ferramentas))
        excesso = len(sessoes) + 1 - limite_de_sessoes
        livres = [chave for chave, antiga in sessoes.items() if not antiga.ocupada]
        for chave in livres[: max(excesso, 0)]:
            del sessoes[chave]
        sessoes[sessao_id] = sessao
        return sessao

    @app.entrypoint
    async def invoke(payload: Any, context: RequestContext) -> JSONResponse | AsyncIterator[Trecho]:
        sessao_id = context.session_id
        if not sessao_id or len(sessao_id) > TAMANHO_MAXIMO_DA_SESSAO:
            return build_resposta_de_erro(400, "sem_sessao", "A invocação precisa de um id de sessão.")
        try:
            pedido = PedidoDoTurno.model_validate(payload)
        except ValidationError:
            return build_resposta_de_erro(
                400,
                "pedido_invalido",
                "O pedido precisa ter só tarefaId (UUID), pergunta "
                f"(texto de 1 a {TAMANHO_MAXIMO_DA_PERGUNTA} caracteres) e, se houver, saldoCentavos (inteiro).",
            )
        try:
            sessao = find_sessao(sessao_id, pedido.tarefa_id)
        except Exception as erro:
            logger.warning("conversa não criada: %s", type(erro).__name__)
            return build_resposta_de_erro(500, "indisponivel", "Não foi possível abrir a conversa agora.")
        if sessao is None:
            return build_resposta_de_erro(
                409, "tarefa_diferente", "Esta conversa já pertence a outra tarefa. Comece uma conversa nova."
            )
        return stream_resposta(sessao, pedido.pergunta, cliente_do_buyer, pedido.saldo_centavos)

    return app


def main() -> None:
    config = load_config(os.environ)
    sessao_aws = boto3.Session(region_name=config.regiao)
    app = create_app(
        config,
        lambda: create_modelo(config, sessao_aws),
        httpx.Client(),
    )
    app.run(host=os.environ.get("APP_HOST") or None)


if __name__ == "__main__":
    main()
