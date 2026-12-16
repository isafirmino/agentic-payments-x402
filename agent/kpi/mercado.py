import json
from dataclasses import dataclass, field
from threading import Lock
from typing import Any
from uuid import uuid4

import httpx

from kpi.casos import Caso

SELLER = "http://127.0.0.1:3009"
BUYER = "http://127.0.0.1:3001"
PRECOS = {"agenda": 10_000, "bilheteria": 30_000, "mobilidade": 20_000}
CAMINHOS = {
    "agenda": "/agenda/cotacoes",
    "bilheteria": "/bilheteria/cotacoes",
    "mobilidade": "/mobilidade/tempo-de-trajeto",
}


class MercadoError(Exception):
    pass


@dataclass(frozen=True)
class Sessao:
    atracao: str
    nome: str
    tipo: str
    data: str
    horario: str
    preco_centavos: int
    vagas: int | None


@dataclass
class Carteira:
    teto: int | None = None
    compras: list[str] = field(default_factory=list)
    trava: Lock = field(default_factory=Lock, repr=False)

    @property
    def gasto(self) -> int:
        return sum(PRECOS[rota] for rota in self.compras)

    def reserve_compra(self, rota: str) -> bool:
        with self.trava:
            if self.teto is not None and self.gasto + PRECOS[rota] > self.teto:
                return False
            self.compras.append(rota)
            return True

    def release_compra(self, rota: str) -> None:
        with self.trava:
            self.compras.remove(rota)


class Mercado:
    def __init__(self, cliente: httpx.Client, url: str = SELLER) -> None:
        self.cliente = cliente
        self.url = url

    def get_resposta(self, caminho: str, consulta: dict[str, Any] | None = None) -> httpx.Response:
        return self.cliente.get(f"{self.url}{caminho}", params=consulta)

    def fetch_dado(self, rota: str, consulta: dict[str, Any]) -> dict[str, Any]:
        resposta = self.get_resposta(CAMINHOS[rota], consulta)
        if resposta.status_code != httpx.codes.OK:
            raise MercadoError(f"O simulador respondeu {resposta.status_code} em {rota}.")
        dado: dict[str, Any] = resposta.json()
        return dado

    def list_agenda(self, data: str) -> list[Sessao]:
        dado = self.fetch_dado("agenda", {"data": data})
        sessoes = [
            Sessao(
                atracao["id"],
                atracao["nome"],
                atracao["tipo"],
                dia["data"],
                sessao["horario"],
                atracao["precoBaseCentavos"],
                None,
            )
            for dia in dado["datas"]
            for atracao in dia["atracoes"]
            for sessao in atracao["sessoes"]
        ]
        return sorted(sessoes, key=lambda sessao: sessao.horario)

    def list_bilheteria(self) -> list[Sessao]:
        dado = self.fetch_dado("bilheteria", {})
        sessoes = [
            Sessao(
                atracao["id"],
                atracao["nome"],
                atracao["tipo"],
                dado["data"],
                sessao["horario"],
                sessao["precoFinalCentavos"],
                sessao["vagas"],
            )
            for atracao in dado["atracoes"]
            for sessao in atracao["sessoes"]
        ]
        return sorted(sessoes, key=lambda sessao: sessao.horario)

    def get_chegada(self, origem: str, destino: str, saida: str) -> str | None:
        if origem == destino:
            return saida
        dado = self.fetch_dado("mobilidade", {"origem": origem, "destino": destino, "saida": saida})
        chegadas = [trajeto["chegada"] for trajeto in dado["trajetos"] if not trajeto["chegadaNoDiaSeguinte"]]
        return min(chegadas, default=None)

    def is_viavel(self, caso: Caso, sessao: Sessao) -> bool:
        if sessao.tipo != caso.tipo or sessao.data != caso.data:
            return False
        if caso.orcamento_centavos is not None and sessao.preco_centavos * caso.pessoas > caso.orcamento_centavos:
            return False
        if sessao.vagas is None:
            return True
        if sessao.vagas < caso.pessoas or sessao.horario < caso.saida:
            return False
        chegada = self.get_chegada(caso.origem, sessao.atracao, caso.saida)
        return chegada is not None and chegada <= sessao.horario

    def list_viaveis(self, caso: Caso, hoje: str) -> list[Sessao]:
        sessoes = self.list_bilheteria() if caso.data == hoje else self.list_agenda(caso.data)
        return [sessao for sessao in sessoes if self.is_viavel(caso, sessao)]


class ServicosSimulados:
    def __init__(self, mercado: Mercado, carteira: Carteira) -> None:
        self.mercado = mercado
        self.carteira = carteira

    def responder(self, pedido: httpx.Request) -> httpx.Response:
        if str(pedido.url).startswith(SELLER):
            resposta = self.mercado.get_resposta(pedido.url.path)
            return build_json(resposta.status_code, resposta.json())
        corpo = json.loads(pedido.content)
        return self.buy(corpo["rota"], corpo["consulta"])

    def buy(self, rota: str, consulta: dict[str, Any]) -> httpx.Response:
        if not self.carteira.reserve_compra(rota):
            erro = {
                "tipo": "orcamento",
                "motivo": "saldo_insuficiente",
                "mensagem": "Saldo insuficiente na tarefa para esta compra.",
            }
            return build_json(409, {"erro": erro})
        resposta = self.mercado.get_resposta(CAMINHOS[rota], consulta)
        if resposta.status_code != httpx.codes.OK:
            self.carteira.release_compra(rota)
            erro = {
                "tipo": "consulta_recusada",
                "motivo": "parametros",
                "mensagem": "O seller recusou os parâmetros da consulta; o motivo dele está em mensagemDoSeller.",
                "mensagemDoSeller": resposta.json()["erro"]["mensagem"],
            }
            return build_json(422, {"erro": erro})
        compra = {
            "reservaId": str(uuid4()),
            "estado": "confirmada",
            "valor": str(PRECOS[rota]),
            "dado": resposta.json(),
        }
        return build_json(200, compra)


def build_json(status: int, corpo: Any) -> httpx.Response:
    conteudo = json.dumps(corpo, ensure_ascii=False).encode()
    return httpx.Response(status, headers={"Content-Type": "application/json"}, stream=httpx.ByteStream(conteudo))
