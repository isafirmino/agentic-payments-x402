import json
from datetime import UTC, datetime
from typing import Any

import pytest

from agente.ferramentas import CHAVE_DO_CACHE, ComprasDaConversa
from agente.horario import get_inicio_minimo
from agente.passeio import CHAVE_DO_PASSEIO, PasseioDaConversa, create_indicar_passeio, find_sessao, format_reais
from agente.prompt import build_prompt
from tests.apoio import read_contrato

DADO = read_contrato("dados/bilheteria.json")["dado"]
MEIO_DIA = datetime(2026, 12, 14, 15, tzinfo=UTC)


class ContextoFalso:
    def __init__(self, estado: dict[str, Any]) -> None:
        self.invocation_state = estado
        self.tool_use = {"toolUseId": "uso_1"}


def run(
    saldo: int | None = 100_000, agora: datetime = MEIO_DIA, dado: Any = DADO, **argumentos: Any
) -> tuple[dict[str, Any], PasseioDaConversa]:
    compras = ComprasDaConversa()
    compras.resultados["agenda"] = json.dumps({"fonte": "agenda", "dado": {}})
    compras.resultados["falhou"] = json.dumps({"erro": {"tipo": "orcamento"}})
    compras.resultados["andamento"] = None
    compras.resultados["bilheteria"] = json.dumps({"fonte": "bilheteria", "dado": dado})
    passeio = PasseioDaConversa(saldo)
    contexto = ContextoFalso({CHAVE_DO_CACHE: compras, CHAVE_DO_PASSEIO: passeio})
    pedido = {"atracao": "barco-baia", "horario": "16:00", "pessoas": 4, **argumentos}
    saida = create_indicar_passeio(lambda: agora)(tool_context=contexto, **pedido)  # type: ignore[operator]
    return json.loads(saida), passeio


def test_mostra_o_cartao_com_os_dados_comprados_e_nao_os_do_modelo() -> None:
    resultado, passeio = run()
    assert resultado == {"cartao": "mostrado", "total": "R$ 528,00"}
    assert passeio.oferta == {
        "atracao": "barco-baia",
        "nome": "Passeio de barco pela baía",
        "data": "2026-12-14",
        "horario": "16:00",
        "pessoas": 4,
        "vagas": 8,
        "precoPorPessoaCentavos": 13200,
    }


@pytest.mark.parametrize(
    ("extra", "tipo"),
    [
        ({"saldo": None}, "indicacao_indisponivel"),
        ({"saldo": 52_799}, "saldo_insuficiente"),
        ({"pessoas": 9}, "sem_vagas"),
        ({"pessoas": 0}, "pedido_invalido"),
        ({"horario": "15:00"}, "sessao_invalida"),
        ({"atracao": "inventada"}, "sessao_invalida"),
        ({"horario": "10:00", "atracao": "barco-lagoa"}, "sessao_invalida"),
        ({"agora": datetime(2026, 12, 14, 19, tzinfo=UTC)}, "sessao_invalida"),
        ({"dado": {**DADO, "data": "2026-12-13"}}, "sessao_invalida"),
    ],
)
def test_recusa_sem_mostrar_cartao(extra: dict[str, Any], tipo: str) -> None:
    resultado, passeio = run(**extra)
    assert resultado["erro"]["tipo"] == tipo
    assert passeio.oferta is None


@pytest.mark.parametrize(
    ("saida", "minimo", "serve"),
    [
        (None, {}, True),
        (14 * 60, {}, True),
        (14 * 60 + 1, {}, False),
        (15 * 60, {"barco-baia": 960}, True),
        (15 * 60, {"barco-baia": 961}, False),
    ],
)
def test_so_mostra_sessao_que_da_tempo(saida: int | None, minimo: dict[str, int], serve: bool) -> None:
    compras = ComprasDaConversa()
    compras.resultados["bilheteria"] = json.dumps({"fonte": "bilheteria", "dado": DADO})
    compras.saida = saida
    compras.inicio_minimo.update(minimo)
    assert (find_sessao(compras, "barco-baia", "16:00", MEIO_DIA) is not None) is serve


def test_saldo_igual_ao_total_serve() -> None:
    assert run(saldo=52_800)[1].oferta is not None


def test_sem_estado_da_conversa_nao_mostra_cartao() -> None:
    contexto = ContextoFalso({})
    saida = create_indicar_passeio()(tool_context=contexto, atracao="a", horario="16:00", pessoas=1)  # type: ignore[operator]
    assert json.loads(saida)["erro"]["tipo"] == "indicacao_indisponivel"


def test_saldo_entra_no_prompt_em_reais() -> None:
    assert format_reais(123_456) == "R$ 1.234,56"
    assert "Saldo do viajante para passeios: R$ 1.000,00." in build_prompt(MEIO_DIA, 100_000)
    assert "Saldo do viajante para passeios: não disponível agora." in build_prompt(MEIO_DIA)


@pytest.mark.parametrize(
    ("resultado", "esperado"),
    [
        ({"dado": {"trajetos": [{"duracaoMinutos": 45}, {"duracaoMinutos": 70}]}}, 14 * 60 + 45),
        ({"dado": {"trajetos": []}}, 38 * 60),
        ({"erro": {"tipo": "orcamento"}}, 16 * 60),
        ({"erro": {"tipo": "pedido_invalido"}}, None),
    ],
)
def test_inicio_minimo_vem_do_trajeto_ou_da_folga(resultado: dict[str, Any], esperado: int | None) -> None:
    assert get_inicio_minimo(json.dumps(resultado), "14:00") == esperado
