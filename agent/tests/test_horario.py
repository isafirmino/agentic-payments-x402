import json
from typing import Any

import pytest

from agente.horario import CHAVE_DA_REGRA, add_regra_de_horario
from tests.apoio import read_contrato

DADO = read_contrato("dados/mobilidade.json")["dado"]


def get_regra(conteudo: dict[str, Any], saida: str = "14:00") -> str | None:
    resultado: dict[str, Any] = json.loads(add_regra_de_horario(json.dumps(conteudo), saida))
    assert {chave: valor for chave, valor in resultado.items() if chave != CHAVE_DA_REGRA} == conteudo
    regra = resultado.get(CHAVE_DA_REGRA)
    assert regra is None or isinstance(regra, str)
    return regra


def build_trajeto(meio: str, chegada: str, dia_seguinte: bool = False) -> dict[str, Any]:
    return {"meio": meio, "duracaoMinutos": 45, "chegada": chegada, "chegadaNoDiaSeguinte": dia_seguinte}


def test_com_o_retrato_do_seller_corta_a_sessao_das_14h30() -> None:
    regra = get_regra({"dado": DADO}) or ""
    assert "de carro, servem as que começam às 14:45 ou depois" in regra
    assert "As que começam antes das 14:45 não dão tempo por nenhum meio" in regra


def test_usa_a_chegada_mais_cedo_qualquer_que_seja_a_ordem() -> None:
    trajetos = [build_trajeto("onibus", "15:08"), build_trajeto("carro", "14:45")]
    regra = get_regra({"dado": {"trajetos": trajetos}}) or ""
    assert regra.index("14:45") < regra.index("15:08")
    assert "antes das 14:45" in regra


@pytest.mark.parametrize("trajetos", [[], [build_trajeto("carro", "00:20", dia_seguinte=True)]])
def test_sem_chegada_hoje_nenhuma_sessao_serve(trajetos: list[dict[str, Any]]) -> None:
    assert "nenhuma sessão dele serve" in (get_regra({"dado": {"trajetos": trajetos}}) or "")


@pytest.mark.parametrize("tipo", ["orcamento", "fornecedor", "compra_incerta", "dado_invalido", "buyer_indisponivel"])
def test_sem_o_trajeto_so_serve_sessao_com_2_horas_de_folga(tipo: str) -> None:
    regra = get_regra({"erro": {"tipo": tipo, "mensagem": "x"}}) or ""
    assert "Recomende só sessão que comece às 16:00 ou depois" in regra
    assert "As que começam antes das 16:00 não são viáveis nem opção" in regra


@pytest.mark.parametrize(("saida", "esperado"), [("21:59", "às 23:59 ou depois"), ("22:00", "não recomende nenhuma")])
def test_folga_que_passa_da_meia_noite(saida: str, esperado: str) -> None:
    assert esperado in (get_regra({"erro": {"tipo": "orcamento", "mensagem": "x"}}, saida) or "")


@pytest.mark.parametrize("tipo", ["pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"])
def test_consulta_que_sera_corrigida_ou_ainda_corre_nao_leva_regra(tipo: str) -> None:
    assert get_regra({"erro": {"tipo": tipo, "mensagem": "x"}}, "2pm") is None
