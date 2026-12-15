import json
from typing import Any

import pytest

from agente.buyer import Compra
from agente.etapas import RegistroDeEtapas, clean_consulta
from agente.ferramentas import ComprasDaConversa

RESERVA = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"
CONSULTA = {"tipo": "barco", "pessoas": 4}


def build_uso(nome: str, entrada: Any, uso: str = "uso_1") -> dict[str, Any]:
    return {"content": [{"toolUse": {"name": nome, "toolUseId": uso, "input": entrada}}]}


def build_saida(texto: str, uso: str = "uso_1") -> dict[str, Any]:
    return {"content": [{"toolResult": {"toolUseId": uso, "content": [{"text": texto}]}}]}


def run_etapa(nome: str, texto: str, compra: Compra | None = None) -> list[dict[str, Any]]:
    compras = ComprasDaConversa()
    if compra is not None:
        compras.por_chamada["uso_1"] = compra
    registro = RegistroDeEtapas(compras)
    etapas = [*registro.read_mensagem(build_uso(nome, CONSULTA)), *registro.read_mensagem(build_saida(texto))]
    assert compras.por_chamada == {}
    return etapas


def build_compra(estado: Any) -> Compra:
    return Compra.model_validate({"reservaId": RESERVA, "estado": estado, "valor": "30000"})


@pytest.mark.parametrize(
    ("estado", "situacao"),
    [
        ("confirmada", "paga"),
        ("pendente", "incerta"),
        ("incerta", "incerta"),
        ("desconhecido", "incerta"),
        ("liberada", "falhou"),
    ],
)
def test_situacao_da_compra_vem_do_estado_do_buyer(estado: str, situacao: str) -> None:
    inicio, fim = run_etapa("comprar_bilheteria", "{}", build_compra(estado))
    assert inicio == {"id": 1, "acao": "bilheteria", "consulta": CONSULTA, "situacao": "iniciada"}
    assert fim == {**inicio, "situacao": situacao, "valor": "30000", "reservaId": RESERVA}


@pytest.mark.parametrize(
    ("nome", "resultado", "situacao"),
    [
        ("consultar_catalogo", {"dado": {}}, "concluida"),
        ("consultar_catalogo", {"erro": {"tipo": "catalogo_indisponivel"}}, "falhou"),
        ("comprar_agenda", {"erro": {"tipo": "orcamento"}, "motivo": "saldo_insuficiente"}, "bloqueada"),
        ("comprar_agenda", {"erro": {"tipo": "orcamento"}, "motivo": "compras_desativadas"}, "bloqueada"),
        ("comprar_agenda", {"erro": {"tipo": "orcamento"}, "motivo": "tarefa_inexistente"}, "falhou"),
        ("comprar_agenda", {"erro": {"tipo": "compra_incerta"}}, "incerta"),
        ("comprar_agenda", {"erro": {"tipo": "oferta_recusada"}}, "falhou"),
        ("comprar_agenda", {"erro": {"tipo": "compra_em_andamento"}}, "repetida"),
        ("comprar_agenda", {"dado": {}, "repetida": "Mesma consulta."}, "repetida"),
        ("comprar_agenda", {"dado": {}}, "falhou"),
    ],
)
def test_situacao_sem_compra_nunca_diz_que_pagou(nome: str, resultado: dict[str, Any], situacao: str) -> None:
    fim = run_etapa(nome, json.dumps(resultado))[-1]
    assert fim["situacao"] == situacao
    assert "valor" not in fim


@pytest.mark.parametrize("texto", ["Error: falhou", "[]"])
def test_resultado_ilegivel_vira_falha(texto: str) -> None:
    assert run_etapa("comprar_trajeto", texto)[-1]["situacao"] == "falhou"


def test_compras_simultaneas_ficam_com_a_propria_etapa() -> None:
    compras = ComprasDaConversa()
    registro = RegistroDeEtapas(compras)
    for uso, nome in (("a", "comprar_agenda"), ("b", "comprar_bilheteria")):
        list(registro.read_mensagem(build_uso(nome, {}, uso)))
    compras.por_chamada["b"] = build_compra("confirmada")
    fim_b = next(iter(registro.read_mensagem(build_saida("{}", "b"))))
    fim_a = next(iter(registro.read_mensagem(build_saida("{}", "a"))))
    assert (fim_a["id"], fim_a["situacao"]) == (1, "falhou")
    assert (fim_b["id"], fim_b["situacao"]) == (2, "paga")


def test_ignora_ferramenta_desconhecida_e_resultado_sem_inicio() -> None:
    registro = RegistroDeEtapas(ComprasDaConversa())
    assert list(registro.read_mensagem(build_uso("outra", {}))) == []
    assert list(registro.read_mensagem(build_saida("{}"))) == []
    assert list(registro.read_mensagem(None)) == []


def test_consulta_so_leva_parametros_no_formato() -> None:
    assert clean_consulta("texto") == {}
    assert clean_consulta(
        {
            "data": "2026-12-15",
            "de": "2026-12-15\n",
            "atracao": "<script>",
            "origem": "museu-historico",
            "saida": "25:00",
            "tipo": "foguete",
            "meio": "carro",
            "pessoas": True,
            "extra": "x",
        }
    ) == {"data": "2026-12-15", "origem": "museu-historico", "meio": "carro"}


def test_resultado_ilegivel_depois_do_pedido_fica_incerto_ou_com_o_estado_da_compra() -> None:
    compras = ComprasDaConversa()
    compras.pedidas.update({"a", "b"})
    compras.por_chamada["b"] = build_compra("confirmada")
    registro = RegistroDeEtapas(compras)
    for uso in ("a", "b"):
        list(registro.read_mensagem(build_uso("comprar_trajeto", {}, uso)))
    fins = [next(iter(registro.read_mensagem(build_saida("Error: falhou", uso)))) for uso in ("a", "b")]
    assert [fim["situacao"] for fim in fins] == ["incerta", "paga"]
    assert compras.pedidas == set()
