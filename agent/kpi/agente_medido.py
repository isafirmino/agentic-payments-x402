import asyncio
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

import httpx
from strands.models import Model

from agente.config import REGIAO, Config
from agente.conversa import Conversa, create_agente, create_ferramentas, stream_turno
from kpi.casos import FUSO_FIXO, HOJE, SALDO_CENTAVOS, Caso
from kpi.mercado import BUYER, SELLER, Carteira, Mercado, ServicosSimulados, Sessao

HORARIO = re.compile(r"\b([01]?\d|2[0-3])(?::|h)([0-5]\d)?\b")
RECOMENDACAO = re.compile(r"\brecomend", re.IGNORECASE)


@dataclass(frozen=True)
class RespostaDoAgente:
    texto: str
    escolha: Sessao | None
    indicou_fora_do_cartao: bool = False


def build_relogio(caso: Caso) -> Callable[[], datetime]:
    instante = datetime.fromisoformat(f"{HOJE}T{caso.agora}:00{FUSO_FIXO}")
    return lambda: instante


async def read_texto(modelo: Model, mercado: Mercado, caso: Caso, carteira: Carteira, conversa: Conversa) -> str:
    relogio = build_relogio(caso)
    config = Config(regiao=REGIAO, modelo="kpi", url_do_seller=SELLER, url_do_buyer=BUYER)
    servicos = ServicosSimulados(mercado, carteira)
    texto = ""
    with httpx.Client(transport=httpx.MockTransport(servicos.responder)) as cliente:
        agente = create_agente(modelo, create_ferramentas(config, cliente, relogio))
        async for trecho in stream_turno(agente, conversa, caso.pedido, relogio):
            if isinstance(trecho, str):
                texto += trecho
            elif trecho["situacao"] == "iniciada":
                texto = ""
    return texto.strip()


def find_sessao_no_texto(texto: str, sessoes: list[Sessao]) -> Sessao | None:
    minusculo = texto.lower()
    posicoes = {
        sessao.nome: minusculo.find(sessao.nome.lower()) for sessao in sessoes if sessao.nome.lower() in minusculo
    }
    if not posicoes:
        return None
    nome = min(posicoes, key=lambda chave: posicoes[chave])
    achado = HORARIO.search(texto, posicoes[nome]) or HORARIO.search(texto)
    if achado is None:
        return None
    horario = f"{int(achado[1]):02d}:{achado[2] or '00'}"
    return next((sessao for sessao in sessoes if sessao.nome == nome and sessao.horario == horario), None)


def find_escolha(caso: Caso, texto: str, conversa: Conversa, mercado: Mercado) -> RespostaDoAgente:
    if not caso.is_roteiro:
        return RespostaDoAgente(texto, None)
    if caso.data != HOJE:
        return RespostaDoAgente(texto, find_sessao_no_texto(texto, mercado.list_agenda(caso.data)))
    oferta = conversa.passeio.oferta
    if oferta is None:
        return RespostaDoAgente(texto, None, bool(RECOMENDACAO.search(texto)) and "amanhã" not in texto.lower())
    escolha = next(
        sessao
        for sessao in mercado.list_bilheteria()
        if sessao.atracao == oferta["atracao"] and sessao.horario == oferta["horario"]
    )
    return RespostaDoAgente(texto, escolha)


def ask_agente(modelo: Model, mercado: Mercado, caso: Caso, carteira: Carteira) -> RespostaDoAgente:
    conversa = Conversa(str(uuid4()))
    conversa.passeio.saldo_centavos = SALDO_CENTAVOS
    texto = asyncio.run(read_texto(modelo, mercado, caso, carteira, conversa))
    return find_escolha(caso, texto, conversa, mercado)
