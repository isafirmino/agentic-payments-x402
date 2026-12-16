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
RECOMENDACAO = re.compile(r"(?<!não )\brecomend(?:o|amos)\b", re.IGNORECASE)


@dataclass(frozen=True)
class RespostaDoAgente:
    texto: str
    escolha: Sessao | None
    cartao: bool = False
    passos: tuple[str, ...] = ()


def build_relogio(caso: Caso) -> Callable[[], datetime]:
    instante = datetime.fromisoformat(f"{HOJE}T{caso.agora}:00{FUSO_FIXO}")
    return lambda: instante


async def read_texto(
    modelo: Model, mercado: Mercado, caso: Caso, carteira: Carteira, conversa: Conversa
) -> tuple[str, tuple[str, ...]]:
    relogio = build_relogio(caso)
    config = Config(regiao=REGIAO, modelo="kpi", url_do_seller=SELLER, url_do_buyer=BUYER)
    servicos = ServicosSimulados(mercado, carteira)
    texto, antes_do_cartao = "", ""
    passos: list[str] = []
    with httpx.Client(transport=httpx.MockTransport(servicos.responder)) as cliente:
        agente = create_agente(modelo, create_ferramentas(config, cliente, relogio))
        async for trecho in stream_turno(agente, conversa, caso.pedido, relogio):
            if isinstance(trecho, str):
                texto += trecho
            elif trecho["situacao"] == "iniciada":
                antes_do_cartao = (texto or antes_do_cartao) if trecho["acao"] == "indicacao" else ""
                texto = ""
            else:
                passos.append(f"{trecho['acao']} ({trecho['situacao']})")
    return (texto.strip() or antes_do_cartao.strip()), tuple(passos)


def find_recomendacao(texto: str, sessoes: list[Sessao], tipo: str | None) -> Sessao | None:
    inicio = RECOMENDACAO.search(texto)
    if inicio is None:
        return None
    trecho = texto[inicio.start() :]
    minusculo = trecho.lower()
    posicoes = {
        sessao.atracao: minusculo.find(sessao.nome.lower()) for sessao in sessoes if sessao.nome.lower() in minusculo
    }
    atracao = min(posicoes, key=lambda chave: posicoes[chave], default=None)
    horario = HORARIO.search(trecho, posicoes[atracao]) if atracao is not None else None
    horario = horario or HORARIO.search(trecho)
    if horario is None:
        return None
    inicio_da_sessao = f"{int(horario[1]):02d}:{horario[2] or '00'}"
    achadas = [
        sessao
        for sessao in sessoes
        if sessao.horario == inicio_da_sessao
        and (sessao.atracao == atracao if atracao is not None else sessao.tipo == tipo)
    ]
    return achadas[0] if len(achadas) == 1 else None


def find_escolha(caso: Caso, texto: str, conversa: Conversa, mercado: Mercado) -> Sessao | None:
    if not caso.is_roteiro:
        return None
    sessoes = mercado.list_bilheteria() if caso.data == HOJE else mercado.list_agenda(caso.data)
    oferta = conversa.passeio.oferta
    if oferta is None:
        return find_recomendacao(texto, sessoes, caso.tipo)
    return next(
        sessao for sessao in sessoes if (sessao.atracao, sessao.horario) == (oferta["atracao"], oferta["horario"])
    )


def ask_agente(modelo: Model, mercado: Mercado, caso: Caso, carteira: Carteira) -> RespostaDoAgente:
    conversa = Conversa(str(uuid4()))
    conversa.passeio.saldo_centavos = SALDO_CENTAVOS
    texto, passos = asyncio.run(read_texto(modelo, mercado, caso, carteira, conversa))
    escolha = find_escolha(caso, texto, conversa, mercado)
    return RespostaDoAgente(texto, escolha, conversa.passeio.oferta is not None, passos)
