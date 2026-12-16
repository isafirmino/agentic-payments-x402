import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from kpi.agente_medido import RespostaDoAgente, ask_agente, build_relogio, find_recomendacao
from kpi.casos import CASOS, HOJE, TETO_UNIDADES, Caso
from kpi.estrategias import choose_sempre_tudo, choose_so_agenda
from kpi.medicao import check_escolha, count_acertos, measure_caso
from kpi.mercado import Carteira, Mercado, MercadoError, ServicosSimulados, Sessao
from kpi.relatorio import build_relatorio, build_resumo
from tests.apoio import ModeloRoteiro, read_contrato

INSTANTE = f"{HOJE}T10:00:00-03:00"
SESSOES = {"14:30": 6, "16:00": 8}
CASO = Caso(1, "precisa do trajeto", "Somos quatro, barco hoje.", "13:50", "barco", 4, HOJE, "museu-historico", "14:00")
SEM_OPCAO = replace(CASO, grupo="sem opção", pessoas=9)
FUTURO = replace(CASO, grupo="agenda basta", data="2026-12-17")
CATALOGO = replace(CASO, grupo="catálogo responde", tipo=None)


def build_atracao(sessoes: list[dict[str, Any]], **extra: Any) -> dict[str, Any]:
    return {"id": "barco-baia", "nome": "Passeio de barco pela baía", "tipo": "barco", "sessoes": sessoes, **extra}


def build_sessao(horario: str, vagas: int) -> dict[str, Any]:
    precos = {
        "precoBaseCentavos": 12000,
        "taxaDeServicoCentavos": 1200,
        "ajusteCentavos": 0,
        "precoFinalCentavos": 13200,
    }
    return {"horario": horario, "vagas": vagas, **precos}


def respond_simulador(pedido: httpx.Request) -> httpx.Response:
    base = {"simulado": True, "atualizadoEm": INSTANTE, "fuso": "America/Sao_Paulo"}
    consulta = pedido.url.params
    if pedido.url.path == "/catalogo":
        return httpx.Response(200, json=read_contrato("catalogo.json"))
    if pedido.url.path == "/agenda/cotacoes":
        atracao = build_atracao([{"horario": horario} for horario in SESSOES], precoBaseCentavos=12000)
        datas = [{"data": consulta["data"], "atracoes": [atracao]}]
        return httpx.Response(200, json={**base, "fonte": "agenda", "moeda": "BRL", "datas": datas})
    if pedido.url.path == "/bilheteria/cotacoes":
        atracao = build_atracao([build_sessao(*sessao) for sessao in SESSOES.items()])
        corpo = {**base, "fonte": "bilheteria", "moeda": "BRL", "data": HOJE, "pessoas": None, "atracoes": [atracao]}
        return httpx.Response(200, json=corpo)
    if consulta["origem"] == "lugar-errado":
        return httpx.Response(404, json={"erro": {"mensagem": "Lugar inexistente."}})
    lugares = {nome: {"id": consulta[nome], "nome": consulta[nome], "tipo": "barco"} for nome in ("origem", "destino")}
    trajeto = {"meio": "carro", "duracaoMinutos": 45, "chegada": "14:45", "chegadaNoDiaSeguinte": False}
    corpo = {**base, "fonte": "mobilidade", **lugares, "saida": consulta["saida"], "pico": False, "trajetos": [trajeto]}
    return httpx.Response(200, json=corpo)


@pytest.fixture
def mercado() -> Mercado:
    return Mercado(httpx.Client(transport=httpx.MockTransport(respond_simulador)))


def get_sessao(mercado: Mercado, horario: str) -> Sessao:
    return next(sessao for sessao in mercado.list_bilheteria() if sessao.horario == horario)


def create_modelo_da_compra_util() -> ModeloRoteiro:
    trajeto = {"origem": "museu-historico", "destino": "barco-baia", "saida": "14:00"}
    indicacao = {"atracao": "barco-baia", "horario": "16:00", "pessoas": 4}
    return ModeloRoteiro(
        [
            {"ferramenta": "comprar_bilheteria", "argumentos": {"tipo": "barco", "pessoas": 4, "saida": "14:00"}},
            {"ferramenta": "comprar_trajeto", "argumentos": trajeto},
            {"ferramenta": "indicar_passeio", "argumentos": indicacao},
            {"texto": "Recomendo o **Passeio de barco pela baía às 16:00**."},
        ]
    )


def test_sao_vinte_casos_numerados_com_os_cinco_grupos() -> None:
    assert [caso.numero for caso in CASOS] == list(range(1, 21))
    assert len({caso.grupo for caso in CASOS}) == 5
    assert all(caso.is_roteiro != (caso.grupo == "catálogo responde") for caso in CASOS)


def test_relogio_usa_o_horario_do_caso() -> None:
    assert build_relogio(CASO)() == datetime(2026, 12, 14, 16, 50, tzinfo=UTC)


def test_sessao_viavel_exige_vaga_tempo_tipo_data_e_orcamento(mercado: Mercado) -> None:
    sessao = get_sessao(mercado, "16:00")
    assert mercado.list_viaveis(CASO, HOJE) == [sessao]
    for caso in (
        SEM_OPCAO,
        replace(CASO, tipo="museu"),
        replace(CASO, data="2026-12-15"),
        replace(CASO, orcamento_centavos=52_799),
        replace(CASO, saida="16:30"),
    ):
        assert not mercado.is_viavel(caso, sessao)
    assert mercado.is_viavel(replace(CASO, orcamento_centavos=52_800), sessao)


def test_mesmo_lugar_chega_na_saida_e_erro_do_simulador_e_explicito(mercado: Mercado) -> None:
    assert mercado.get_chegada("centro", "centro", "14:00") == "14:00"
    with pytest.raises(MercadoError):
        mercado.get_chegada("lugar-errado", "centro", "14:00")


def test_so_agenda_cai_na_sessao_inalcancavel_e_sempre_tudo_acerta_pagando_mais(mercado: Mercado) -> None:
    barata, cara = Carteira(), Carteira()
    so_agenda = choose_so_agenda(mercado, CASO, barata)
    sempre_tudo = choose_sempre_tudo(mercado, CASO, cara)
    assert so_agenda is not None
    assert sempre_tudo is not None
    assert (so_agenda.horario, barata.gasto) == ("14:30", 10_000)
    assert (sempre_tudo.horario, cara.gasto) == ("16:00", 60_000)


def test_sempre_tudo_compra_as_tres_mesmo_sem_candidata(mercado: Mercado) -> None:
    for caso in (SEM_OPCAO, CATALOGO, replace(CASO, orcamento_centavos=1)):
        carteira = Carteira()
        assert choose_sempre_tudo(mercado, caso, carteira) is None
        assert carteira.compras == ["agenda", "bilheteria", "mobilidade"]


def test_escolha_certa_depende_de_haver_opcao(mercado: Mercado) -> None:
    certa = get_sessao(mercado, "16:00")
    assert check_escolha(mercado, CASO, certa, [certa]) is True
    assert check_escolha(mercado, CASO, get_sessao(mercado, "14:30"), [certa]) is False
    assert check_escolha(mercado, CASO, None, [certa]) is False
    assert check_escolha(mercado, SEM_OPCAO, None, []) is True
    assert check_escolha(mercado, SEM_OPCAO, certa, []) is False
    assert check_escolha(mercado, CATALOGO, None, []) is None


def test_sem_opcao_aceita_alternativa_de_outro_tipo_so_se_ela_for_viavel(mercado: Mercado) -> None:
    sem_museu = replace(SEM_OPCAO, tipo="museu", pessoas=4)
    assert check_escolha(mercado, sem_museu, get_sessao(mercado, "16:00"), []) is True
    assert check_escolha(mercado, sem_museu, get_sessao(mercado, "14:30"), []) is False


def test_mede_o_agente_com_as_ferramentas_reais(mercado: Mercado) -> None:
    modelo = create_modelo_da_compra_util()
    medida = measure_caso(mercado, CASO, lambda *pedido: ask_agente(modelo, *pedido))
    assert medida.agente.deu_certo is True
    assert medida.agente.gasto == TETO_UNIDADES
    assert medida.agente.compras == ("bilheteria", "mobilidade")
    assert medida.so_agenda.deu_certo is False
    assert medida.sempre_tudo.deu_certo is True


def test_usa_o_texto_escrito_antes_do_cartao(mercado: Mercado) -> None:
    modelo = create_modelo_da_compra_util()
    modelo.respostas[0]["texto"] = "Vou ver as vagas."
    modelo.respostas[-2]["texto"] = "Recomendo o das 16:00."
    modelo.respostas[-1] = {"texto": " "}
    resposta = ask_agente(modelo, mercado, CASO, Carteira(TETO_UNIDADES))
    assert (resposta.cartao, resposta.texto) == (True, "Recomendo o das 16:00.")
    assert resposta.passos == ("bilheteria (paga)", "mobilidade (paga)", "indicacao (concluida)")


def test_cartao_aparece_mesmo_sem_o_modelo_chamar_a_ferramenta(mercado: Mercado) -> None:
    modelo = create_modelo_da_compra_util()
    modelo.respostas.pop(2)
    resposta = ask_agente(modelo, mercado, CASO, Carteira(TETO_UNIDADES))
    assert resposta.cartao is True
    assert resposta.passos == ("bilheteria (paga)", "mobilidade (paga)")


def test_sem_cartao_vale_a_recomendacao_do_texto(mercado: Mercado) -> None:
    def perguntar(texto: str) -> bool | None:
        modelo = ModeloRoteiro([{"texto": texto}])
        return measure_caso(mercado, CASO, lambda *pedido: ask_agente(modelo, *pedido)).agente.deu_certo

    assert perguntar("Recomendo o **Passeio de barco pela baía às 16:00**.") is True
    assert perguntar("Recomendo o **Passeio de barco pela baía às 14:30**.") is False
    assert perguntar("Passeio de barco pela baía: 16:00. Qual você prefere?") is False


def test_agente_sem_cartao_so_acerta_quando_nao_recomenda(mercado: Mercado) -> None:
    def perguntar(texto: str) -> bool | None:
        modelo = ModeloRoteiro([{"texto": texto}])
        return measure_caso(mercado, SEM_OPCAO, lambda *pedido: ask_agente(modelo, *pedido)).agente.deu_certo

    assert perguntar("Hoje não há mais opção.") is True
    assert perguntar("Recomendo o passeio das 16:00.") is False
    assert perguntar("Vocês são nove, certo?") is False


def test_le_do_texto_a_escolha_para_outra_data(mercado: Mercado) -> None:
    modelo = ModeloRoteiro([{"texto": "Recomendo o **Passeio de barco pela baía às 14h30**."}])
    medida = measure_caso(mercado, FUTURO, lambda *pedido: ask_agente(modelo, *pedido))
    assert medida.agente.escolha is not None
    assert medida.agente.escolha.horario == "14:30"
    assert medida.agente.deu_certo is True
    sessoes = mercado.list_agenda("2026-12-17")
    certas = (
        "Há o das 14:30. Recomendo o horário das 16:00, no Passeio de barco pela baía.",
        "Recomendamos o horário das 16h.",
    )
    for texto in certas:
        assert find_recomendacao(texto, sessoes, "barco") == sessoes[1]
    sem_escolha = (
        "Não sei.",
        "Passeio de barco pela baía às 16:00",
        "Não recomendo o Passeio de barco pela baía às 16:00",
        "Recomendo o Passeio de barco pela baía",
        "Recomendo o Passeio de barco pela baía às 12:00",
    )
    for texto in sem_escolha:
        assert find_recomendacao(texto, sessoes, "barco") is None


def test_pergunta_de_catalogo_fica_fora_do_kpi(mercado: Mercado) -> None:
    modelo = ModeloRoteiro([{"texto": "Temos dois passeios."}])
    medida = measure_caso(mercado, CATALOGO, lambda *pedido: ask_agente(modelo, *pedido))
    assert (medida.agente.deu_certo, medida.agente.gasto) == (None, 0)
    assert count_acertos([medida.agente]) == (0, 0)


def test_falha_do_agente_conta_como_erro(mercado: Mercado) -> None:
    def falhar(*_: Any) -> RespostaDoAgente:
        raise RuntimeError("segredo")

    medida = measure_caso(mercado, SEM_OPCAO, falhar)
    assert medida.agente.deu_certo is False
    assert medida.resposta.texto == "Falha na resposta: RuntimeError."


def test_caso_fora_do_grupo_declarado_interrompe(mercado: Mercado) -> None:
    with pytest.raises(ValueError, match="não corresponde"):
        measure_caso(mercado, replace(CASO, grupo="sem opção"), lambda *_: RespostaDoAgente("", None))


def test_compra_simulada_respeita_o_teto_e_repassa_a_recusa(mercado: Mercado) -> None:
    carteira = Carteira(40_000)
    servicos = ServicosSimulados(mercado, carteira)
    trajeto = {"origem": "lugar-errado", "destino": "barco-baia", "saida": "14:00"}
    assert servicos.buy("mobilidade", trajeto).status_code == 422
    assert carteira.gasto == 0
    assert servicos.buy("bilheteria", {}).status_code == 200
    recusada = servicos.buy("mobilidade", {**trajeto, "origem": "centro"})
    assert recusada.status_code == 409
    assert json.loads(recusada.read())["erro"]["motivo"] == "saldo_insuficiente"
    assert carteira.gasto == 30_000


def test_compras_simultaneas_nao_passam_do_teto(mercado: Mercado) -> None:
    carteira = Carteira(TETO_UNIDADES)
    servicos = ServicosSimulados(mercado, carteira)
    consulta = {"origem": "centro", "destino": "barco-baia", "saida": "14:00"}
    with ThreadPoolExecutor(max_workers=5) as executor:
        respostas = list(executor.map(lambda _: servicos.buy("mobilidade", consulta).status_code, range(5)))
    assert sorted(respostas) == [200, 200, 409, 409, 409]
    assert carteira.gasto == 40_000


def test_relatorio_traz_resumo_casos_e_respostas(mercado: Mercado) -> None:
    modelo = create_modelo_da_compra_util()
    medidas = [
        measure_caso(mercado, CASO, lambda *pedido: ask_agente(modelo, *pedido)),
        measure_caso(mercado, CATALOGO, lambda *_: RespostaDoAgente("", None)),
    ]
    relatorio = build_relatorio([medidas, medidas], "modelo-falso", "15/12/2026 às 21:00")
    assert "| Só agenda | 0 de 2 | 0% | 0,02 |" in relatorio
    assert "| Sempre tudo | 2 de 2 | 100% | 0,12 |" in relatorio
    assert "| Agente | 2 de 2 | 100% | 0,05 |" in relatorio
    assert "fora do KPI · 0,00" in relatorio
    assert "Rodadas: 2. Acertos do agente em cada uma: 1 de 1, 1 de 1." in relatorio
    assert "> Recomendo o **Passeio de barco pela baía às 16:00**." in relatorio
    assert "sem roteiro" in "\n".join(build_resumo([medidas[1:]]))
