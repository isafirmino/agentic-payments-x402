import json
from datetime import UTC, datetime
from typing import Any, get_args

import pytest

from agente.dados import Meio
from agente.horario import (
    AVISO_DE_OUTRAS_ATRACOES,
    CHAVE_DA_REGRA,
    LEMBRETE_DO_CARTAO,
    NOMES_DOS_MEIOS,
    FiltroDaBilheteria,
    add_regra_da_bilheteria,
    add_regra_de_horario,
)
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
        "Não ofereça as que começam antes das 14:45: não dá tempo por nenhum meio. "
        f"{AVISO_DE_OUTRAS_ATRACOES} Nelas, recomende só as sessões que começam às 16:00 ou depois, "
        f"dizendo que dá tempo, sem comprar outro trajeto. {LEMBRETE_DO_CARTAO}"
    )


def test_perto_da_meia_noite_nao_libera_as_outras_atracoes() -> None:
    regra = get_regra(build_dado(("carro", 45)), saida="22:30") or ""
    assert "às 23:15 ou depois" in regra
    assert AVISO_DE_OUTRAS_ATRACOES in regra
    assert "Nelas, recomende" not in regra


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
        f"se dá tempo. Não as chame de viáveis nem as ofereça como opção. {LEMBRETE_DO_CARTAO}"
    )


@pytest.mark.parametrize(("saida", "esperado"), [("21:59", "às 23:59 ou depois"), ("22:00", "Não recomende nenhuma")])
def test_folga_que_passa_da_meia_noite(saida: str, esperado: str) -> None:
    assert esperado in (get_regra({"erro": {"tipo": "orcamento", "mensagem": "x"}}, saida) or "")


@pytest.mark.parametrize("tipo", ["pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"])
def test_consulta_que_sera_corrigida_ou_ainda_corre_nao_leva_regra(tipo: str) -> None:
    assert get_regra({"erro": {"tipo": tipo, "mensagem": "x"}}, "2pm") is None


def test_todo_meio_tem_nome() -> None:
    assert set(NOMES_DOS_MEIOS) == set(get_args(Meio))


BILHETERIA = read_contrato("dados/bilheteria.json")["dado"]


def apply_bilheteria(saida: str | None, hora_em_utc: int = 15, dia: int = 14) -> tuple[list[str], str]:
    agora = datetime(2026, 12, dia, hora_em_utc, 48, tzinfo=UTC)
    resultado = json.loads(add_regra_da_bilheteria(json.dumps({"dado": BILHETERIA}), saida, agora))
    horarios = [sessao["horario"] for atracao in resultado["dado"]["atracoes"] for sessao in atracao["sessoes"]]
    return horarios, resultado[CHAVE_DA_REGRA]


def test_retira_as_sessoes_que_ja_comecaram_hoje() -> None:
    assert apply_bilheteria(None)[0] == ["14:30", "16:00", "17:30"]
    assert apply_bilheteria(None, hora_em_utc=17)[0] == ["16:00", "17:30"]


def test_vagas_de_outro_dia_nao_sao_oferecidas() -> None:
    horarios, regra = apply_bilheteria("08:00", hora_em_utc=10, dia=15)
    assert horarios == []
    assert "não são de hoje" in regra
    assert "dá tempo" not in regra


def test_saida_as_16h_retira_a_das_16h_e_manda_confirmar_o_trajeto_da_proxima() -> None:
    horarios, regra = apply_bilheteria("16:00", hora_em_utc=17)
    assert horarios == ["17:30"]
    assert "A sessão das 17:30 de barco-baia começa menos de 2 horas depois da saída" in regra
    assert "comprar_trajeto com destino barco-baia" in regra


def test_sessao_a_menos_de_duas_horas_pede_o_trajeto() -> None:
    horarios, regra = apply_bilheteria("15:30")
    assert horarios == ["16:00", "17:30"]
    assert "menos de 2 horas" in regra
    horarios, regra = apply_bilheteria("14:00", hora_em_utc=12)
    assert "A sessão das 14:30" in regra
    horarios, regra = apply_bilheteria("14:30", hora_em_utc=12)
    assert horarios == ["16:00", "17:30"]
    assert "menos de 2 horas" in regra


def test_folga_conta_da_hora_atual_quando_a_saida_ja_passou() -> None:
    horarios, regra = apply_bilheteria("14:00", hora_em_utc=18)
    assert horarios == ["16:00", "17:30"]
    assert "A sessão das 16:00 de barco-baia começa menos de 2 horas" in regra
    assert "saida 15:48" in regra


def test_todas_com_duas_horas_de_folga_dispensam_o_trajeto() -> None:
    horarios, regra = apply_bilheteria("07:30", hora_em_utc=9)
    assert horarios[-1] == "10:00"
    assert "dá tempo. Não compre o trajeto" in regra


def test_sem_sessao_restante_diz_que_nao_ha_opcao_hoje() -> None:
    horarios, regra = apply_bilheteria("18:00")
    assert horarios == []
    assert "Há sessões com vagas hoje, mas nenhuma começa depois das 18:00, em nenhum tipo de passeio" in regra
    assert "comprar_agenda com data 2026-12-15" in regra
    assert "amanhã (terça-feira, 2026-12-15)" in regra


def test_tipo_sem_opcao_ja_traz_os_outros_passeios_de_hoje() -> None:
    agora = datetime(2026, 12, 14, 17, 48, tzinfo=UTC)
    filtro = FiltroDaBilheteria(tipo="city-tour", pessoas=4)
    resultado = json.loads(add_regra_da_bilheteria(json.dumps({"dado": BILHETERIA}), "14:48", agora, filtro))
    assert [atracao["id"] for atracao in resultado["dado"]["atracoes"]] == ["barco-baia"]
    assert "já recomende um deles, sem perguntar qual tipo" in resultado[CHAVE_DA_REGRA]
    assert "comprar_trajeto com destino barco-baia" in resultado[CHAVE_DA_REGRA]


def test_grupo_maior_que_as_vagas_retira_a_sessao() -> None:
    agora = datetime(2026, 12, 14, 12, tzinfo=UTC)
    filtro = FiltroDaBilheteria(atracao="barco-baia", pessoas=12)
    resultado = json.loads(add_regra_da_bilheteria(json.dumps({"dado": BILHETERIA}), None, agora, filtro))
    assert [sessao["horario"] for sessao in resultado["dado"]["atracoes"][0]["sessoes"]] == ["17:30"]


def test_sem_vagas_no_dado_nao_fala_em_horario() -> None:
    vazio = {**BILHETERIA, "atracoes": []}
    agora = datetime(2026, 12, 14, 15, tzinfo=UTC)
    regra = json.loads(add_regra_da_bilheteria(json.dumps({"dado": vazio}), "14:00", agora))[CHAVE_DA_REGRA]
    assert "Não há sessão com vagas hoje" in regra


def test_bilheteria_que_falhou_passa_sem_mudanca() -> None:
    resultado = json.dumps({"erro": {"tipo": "orcamento", "mensagem": "x"}})
    assert add_regra_da_bilheteria(resultado, "14:00", datetime(2026, 12, 14, tzinfo=UTC)) == resultado
