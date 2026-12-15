import json
from collections.abc import Iterator
from typing import Any, Literal, get_args

from agente.buyer import Compra, EstadoDaCompra
from agente.dados import Meio, TipoDeAtracao
from agente.ferramentas import PESSOAS_MAXIMAS, ComprasDaConversa, find_parametro_invalido

Acao = Literal["catalogo", "agenda", "bilheteria", "mobilidade", "indicacao"]
Situacao = Literal["iniciada", "concluida", "paga", "incerta", "bloqueada", "repetida", "falhou"]
Etapa = dict[str, Any]

ACOES: dict[str, Acao] = {
    "consultar_catalogo": "catalogo",
    "comprar_agenda": "agenda",
    "comprar_bilheteria": "bilheteria",
    "comprar_trajeto": "mobilidade",
    "indicar_passeio": "indicacao",
}
SITUACOES_DO_ERRO: dict[str, Situacao] = {"compra_incerta": "incerta", "compra_em_andamento": "repetida"}
MOTIVOS_DO_TETO = ("saldo_insuficiente", "compras_desativadas")
TEXTOS_DA_CONSULTA = ("data", "de", "ate", "atracao", "origem", "destino", "saida")
SITUACOES_DA_COMPRA: dict[EstadoDaCompra, Situacao] = {
    "confirmada": "paga",
    "pendente": "incerta",
    "incerta": "incerta",
    "desconhecido": "incerta",
    "liberada": "falhou",
}


def clean_consulta(entrada: Any) -> dict[str, str | int]:
    if not isinstance(entrada, dict):
        return {}
    consulta: dict[str, str | int] = {}
    for nome in TEXTOS_DA_CONSULTA:
        valor = entrada.get(nome)
        if isinstance(valor, str) and find_parametro_invalido({nome: valor}) is None:
            consulta[nome] = valor
    for nome, aceitos in (("tipo", get_args(TipoDeAtracao)), ("meio", get_args(Meio))):
        if entrada.get(nome) in aceitos:
            consulta[nome] = entrada[nome]
    pessoas = entrada.get("pessoas")
    if type(pessoas) is int and 1 <= pessoas <= PESSOAS_MAXIMAS:
        consulta["pessoas"] = pessoas
    return consulta


def parse_resultado(bloco: dict[str, Any]) -> dict[str, Any] | None:
    try:
        resultado = json.loads(bloco["content"][0]["text"])
    except (KeyError, IndexError, TypeError, ValueError):
        return None
    return resultado if isinstance(resultado, dict) else None


def classify_resultado(acao: Acao, resultado: dict[str, Any] | None, compra: Compra | None, pedida: bool) -> Situacao:
    if compra is not None:
        return SITUACOES_DA_COMPRA[compra.estado]
    if resultado is None:
        return "incerta" if pedida else "falhou"
    if "repetida" in resultado:
        return "repetida"
    erro = resultado.get("erro")
    if not isinstance(erro, dict):
        return "concluida" if acao in ("catalogo", "indicacao") else "falhou"
    if erro.get("tipo") == "orcamento" and resultado.get("motivo") in MOTIVOS_DO_TETO:
        return "bloqueada"
    return SITUACOES_DO_ERRO.get(str(erro.get("tipo")), "falhou")


class RegistroDeEtapas:
    def __init__(self, compras: ComprasDaConversa) -> None:
        self.compras = compras
        self.abertas: dict[str, Etapa] = {}
        self.total = 0

    def read_mensagem(self, mensagem: Any) -> Iterator[Etapa]:
        blocos = mensagem.get("content", []) if isinstance(mensagem, dict) else []
        for bloco in blocos:
            if "toolUse" in bloco:
                yield from self.start_etapa(bloco["toolUse"])
            elif "toolResult" in bloco:
                yield from self.finish_etapa(bloco["toolResult"])

    def start_etapa(self, uso: dict[str, Any]) -> Iterator[Etapa]:
        acao = ACOES.get(uso["name"])
        if acao is None:
            return
        self.total += 1
        etapa: Etapa = {"id": self.total, "acao": acao, "consulta": clean_consulta(uso.get("input"))}
        self.abertas[uso["toolUseId"]] = etapa
        yield {**etapa, "situacao": "iniciada"}

    def finish_etapa(self, bloco: dict[str, Any]) -> Iterator[Etapa]:
        uso_id = bloco["toolUseId"]
        etapa = self.abertas.pop(uso_id, None)
        if etapa is None:
            return
        compra = self.compras.por_chamada.pop(uso_id, None)
        pedida = uso_id in self.compras.pedidas
        self.compras.pedidas.discard(uso_id)
        situacao = classify_resultado(etapa["acao"], parse_resultado(bloco), compra, pedida)
        extra = {} if compra is None else {"valor": compra.valor, "reservaId": compra.reserva_id}
        yield {**etapa, "situacao": situacao, **extra}
