import json
from datetime import UTC, datetime
from typing import Any

import pytest

from agente.buyer import ClienteDoBuyer
from agente.ferramentas import (
    CHAVE_DA_TAREFA,
    CHAVE_DO_CACHE,
    ComprasDaConversa,
    create_ferramentas_de_compra,
)
from agente.horario import get_duracao_do_trajeto
from agente.passeio import (
    CHAVE_DO_PASSEIO,
    PasseioDaConversa,
    create_indicar_passeio,
    format_reais,
    show_cartao_do_texto,
)
from agente.prompt import build_prompt
from tests.apoio import BUYER, BuyerDoRoteiro, ContextoFalso, create_cliente, read_contrato

DADO = read_contrato("dados/bilheteria.json")["dado"]
MEIO_DIA = datetime(2026, 12, 14, 15, tzinfo=UTC)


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


def show_do_texto(
    texto: str,
    pessoas: int | None = 4,
    saldo: int | None = 100_000,
    maximo: int | None = None,
    antes: str | None = None,
) -> str | None:
    compras = ComprasDaConversa()
    compras.resultados["bilheteria"] = json.dumps({"fonte": "bilheteria", "dado": DADO})
    compras.pessoas = pessoas
    compras.save_saida("14:00")
    compras.valor_maximo_centavos = maximo
    passeio = PasseioDaConversa(saldo, None if antes is None else {"atracao": "barco-baia", "horario": antes})
    show_cartao_do_texto(passeio, compras, texto, MEIO_DIA)
    return None if passeio.oferta is None else passeio.oferta["horario"]


def test_recomendacao_sem_ferramenta_tambem_mostra_o_cartao() -> None:
    assert show_do_texto("Recomendo o **Passeio de barco pela baía às 16:00**.") == "16:00"


@pytest.mark.parametrize(
    "texto",
    [
        "Há o Passeio de barco pela baía às 16:00.",
        "Não recomendo o Passeio de barco pela baía às 16:00.",
        "Recomendo o Passeio de barco pela baía às 14:30.",
        "Recomendo o das 16:00.",
        "Recomendo o Museu Imaginário às 16:00.",
    ],
)
def test_texto_sem_recomendacao_valida_nao_mostra_cartao(texto: str) -> None:
    assert show_do_texto(texto) is None


def test_cartao_do_texto_confere_grupo_vagas_e_saldo() -> None:
    texto = "Recomendo o Passeio de barco pela baía às 16:00."
    assert show_do_texto(texto, pessoas=None) is None
    assert show_do_texto(texto, pessoas=9) is None
    assert show_do_texto(texto, saldo=None) is None
    assert show_do_texto(texto, saldo=52_799) is None
    assert show_do_texto(texto, maximo=52_799) is None
    assert show_do_texto(texto, maximo=52_800) == "16:00"


def test_cartao_acompanha_a_recomendacao_do_texto() -> None:
    texto = "Recomendo o Passeio de barco pela baía às {}."
    assert show_do_texto(texto.format("16:00"), antes="17:30") == "16:00"
    assert show_do_texto(texto.format("17:30"), antes="17:30") == "17:30"
    assert show_do_texto(texto.format("14:30"), antes="17:30") is None
    assert show_do_texto("Veja o cartão.", antes="17:30") == "17:30"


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
    ("saidas", "agora", "serve"),
    [
        (["14:00"], MEIO_DIA, True),
        (["14:01"], MEIO_DIA, False),
        (["14:00", None], datetime(2026, 12, 14, 18, 50, tzinfo=UTC), False),
        (["15:30", None], MEIO_DIA, False),
    ],
)
def test_cartao_respeita_a_saida_dita_nas_compras(saidas: list[str | None], agora: datetime, serve: bool) -> None:
    assert run_compras(saidas, [], agora) is serve


@pytest.mark.parametrize(
    ("saida", "agora", "serve"),
    [
        ("15:15", MEIO_DIA, True),
        ("15:16", MEIO_DIA, False),
        ("15:00", datetime(2026, 12, 14, 18, 16, tzinfo=UTC), False),
    ],
)
def test_cartao_usa_o_trajeto_comprado_mesmo_depois_de_outra_consulta(saida: str, agora: datetime, serve: bool) -> None:
    assert run_compras([saida], [saida], agora) is serve


def run_compras(saidas: list[str | None], trajetos: list[str], agora: datetime) -> bool:
    buyer = BuyerDoRoteiro()
    cliente = ClienteDoBuyer(BUYER, create_cliente(buyer.responder))
    ferramentas: dict[str, Any] = {
        item.tool_name: item for item in create_ferramentas_de_compra(cliente, lambda: agora)
    }
    estado = {
        CHAVE_DA_TAREFA: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
        CHAVE_DO_CACHE: ComprasDaConversa(),
        CHAVE_DO_PASSEIO: PasseioDaConversa(100_000),
    }
    contexto = ContextoFalso(estado)
    for rota in ("bilheteria", "bilheteria", "mobilidade"):
        buyer.queue_resposta(rota, 200, build_compra_do_buyer(rota))

    def buy_bilheteria(saida: str | None) -> None:
        ferramentas["comprar_bilheteria"](tool_context=contexto, tipo="barco", pessoas=4, saida=saida)

    for saida in saidas:
        buy_bilheteria(saida)
    for saida in trajetos:
        ferramentas["comprar_trajeto"](
            tool_context=contexto, origem="museu-historico", destino="barco-baia", saida=saida
        )
        buy_bilheteria(saida)
    resultado = create_indicar_passeio(lambda: agora)(  # type: ignore[operator]
        tool_context=contexto, atracao="barco-baia", horario="16:00", pessoas=4
    )
    return "cartao" in json.loads(resultado)


def build_compra_do_buyer(rota: str) -> dict[str, Any]:
    return {
        "reservaId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
        "valor": "30000",
        "estado": "confirmada",
        "hash": f"0x{'11' * 32}",
        "saldoDisponivel": "20000",
        "dado": read_contrato(f"dados/{rota}.json")["dado"],
    }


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
        ({"dado": {"trajetos": [{"duracaoMinutos": 45}, {"duracaoMinutos": 70}]}}, 45),
        ({"dado": {"trajetos": []}}, 24 * 60),
        ({"erro": {"tipo": "orcamento"}}, 120),
        ({"erro": {"tipo": "pedido_invalido"}}, None),
    ],
)
def test_duracao_vem_do_trajeto_ou_da_folga(resultado: dict[str, Any], esperado: int | None) -> None:
    assert get_duracao_do_trajeto(json.dumps(resultado)) == esperado
