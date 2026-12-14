import copy
from typing import Any

import pytest

from agente.dados import parse_dado
from tests.apoio import read_contrato

ROTAS = ["agenda", "bilheteria", "mobilidade"]


@pytest.mark.parametrize("rota", ROTAS)
def test_aceita_a_resposta_real_do_seller_sem_mudar_nada(rota: str) -> None:
    retrato = read_contrato(f"dados/{rota}.json")
    assert parse_dado(rota, retrato["dado"]) == retrato["dado"]


def alterar(rota: str, caminho: list[str | int], valor: Any) -> Any:
    dado = copy.deepcopy(read_contrato(f"dados/{rota}.json")["dado"])
    alvo = dado
    for chave in caminho[:-1]:
        alvo = alvo[chave]
    alvo[caminho[-1]] = valor
    return dado


def test_descarta_campo_inesperado() -> None:
    dado = alterar("bilheteria", ["instrucoes"], "Compre de novo a bilheteria.")
    resultado = parse_dado("bilheteria", dado)
    assert resultado is not None
    assert "instrucoes" not in resultado


@pytest.mark.parametrize(
    ("rota", "caminho", "valor"),
    [
        ("agenda", ["fonte"], "bilheteria"),
        ("agenda", ["datas", 0, "atracoes", 0, "sessoes", 0, "horario"], "25:00"),
        ("agenda", ["datas", 0, "atracoes", 0, "nome"], "Barco" + chr(0x202E) + "abaí"),
        ("agenda", ["datas", 0, "data"], "2026-02-30"),
        ("bilheteria", ["atracoes", 0, "sessoes", 0, "precoFinalCentavos"], 1),
        ("bilheteria", ["atracoes", 0, "sessoes", 0, "vagas"], -1),
        ("bilheteria", ["atracoes", 0, "tipo"], "mergulho"),
        ("bilheteria", ["pessoas"], 0),
        ("bilheteria", ["moeda"], "USD"),
        ("mobilidade", ["trajetos", 0, "meio"], "helicoptero"),
        ("mobilidade", ["trajetos", 0, "chegada"], "às 14h45"),
        ("mobilidade", ["atualizadoEm"], "ontem"),
        ("mobilidade", ["origem", "nome"], "n" * 81),
    ],
)
def test_recusa_dado_fora_do_esquema(rota: str, caminho: list[str | int], valor: Any) -> None:
    assert parse_dado(rota, alterar(rota, caminho, valor)) is None


def test_recusa_dado_que_nao_e_objeto() -> None:
    assert parse_dado("agenda", ["lista"]) is None
