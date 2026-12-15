import json
from typing import Any, get_args

import pytest

from agente.dados import Meio
from agente.horario import CHAVE_DA_REGRA, NOMES_DOS_MEIOS, add_regra_de_horario
from tests.apoio import read_contrato

DADO = read_contrato("dados/mobilidade.json")["dado"]


def get_regra(conteudo: dict[str, Any], saida: str = "14:00", meio: Meio | None = None) -> str | None:
    resultado: dict[str, Any] = json.loads(add_regra_de_horario(json.dumps(conteudo), "barco-baia", saida, meio))
    assert {chave: valor for chave, valor in resultado.items() if chave != CHAVE_DA_REGRA} == conteudo
    regra = resultado.get(CHAVE_DA_REGRA)
    assert regra is None or isinstance(regra, str)
    return regra


def build_dado(*trajetos: tuple[str, int]) -> dict[str, Any]:
    return {
        "dado": {
            "trajetos": [
                {"meio": meio, "duracaoMinutos": duracao, "chegada": "14:01", "chegadaNoDiaSeguinte": False}
                for meio, duracao in trajetos
            ]
        }
    }


def test_com_o_retrato_do_seller_corta_a_sessao_das_14h30() -> None:
    assert get_regra({"dado": DADO}) == (
        "Para barco-baia: de carro, servem as sessões com vagas que começam às 14:45 ou depois; "
        "de ônibus, servem as sessões com vagas que começam às 15:08 ou depois. "
        "Não ofereça as que começam antes das 14:45: não dá tempo por nenhum meio."
    )


def test_calcula_a_chegada_sem_confiar_na_do_seller_nem_na_ordem() -> None:
    regra = get_regra(build_dado(("onibus", 68), ("carro", 45))) or ""
    assert regra.index("14:45") < regra.index("15:08")
    assert "14:01" not in regra


def test_com_um_meio_so_nao_fala_pelos_outros() -> None:
    regra = get_regra(build_dado(("onibus", 68)), meio="onibus") or ""
    assert "não dá tempo de ônibus; os outros meios não foram consultados" in regra
    assert "nenhum meio" not in regra


@pytest.mark.parametrize("conteudo", [build_dado(), build_dado(("carro", 600))])
def test_sem_chegada_hoje_nenhuma_sessao_serve(conteudo: dict[str, Any]) -> None:
    assert get_regra(conteudo) == "Para barco-baia: não dá para chegar hoje por nenhum meio."


@pytest.mark.parametrize("tipo", ["orcamento", "fornecedor", "compra_incerta", "dado_invalido", "buyer_indisponivel"])
def test_sem_o_trajeto_so_recomenda_sessao_com_2_horas_de_folga(tipo: str) -> None:
    assert get_regra({"erro": {"tipo": tipo, "mensagem": "x"}}) == (
        "O trajeto até barco-baia não foi confirmado. Para esse destino, recomende só sessão com vagas que comece "
        "às 16:00 ou depois. Sobre as que começam entre 14:00 e 16:00, diga só que não foi possível confirmar "
        "se dá tempo. Não as chame de viáveis nem as ofereça como opção."
    )


@pytest.mark.parametrize(("saida", "esperado"), [("21:59", "às 23:59 ou depois"), ("22:00", "Não recomende nenhuma")])
def test_folga_que_passa_da_meia_noite(saida: str, esperado: str) -> None:
    assert esperado in (get_regra({"erro": {"tipo": "orcamento", "mensagem": "x"}}, saida) or "")


@pytest.mark.parametrize("tipo", ["pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"])
def test_consulta_que_sera_corrigida_ou_ainda_corre_nao_leva_regra(tipo: str) -> None:
    assert get_regra({"erro": {"tipo": tipo, "mensagem": "x"}}, "2pm") is None


def test_todo_meio_tem_nome() -> None:
    assert set(NOMES_DOS_MEIOS) == set(get_args(Meio))
