import json
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from agente.dados import Meio

FUSO_DO_DESTINO = "America/Sao_Paulo"
FOLGA_SEM_TRAJETO_EM_MINUTOS = 120
MINUTOS_DO_DIA = 24 * 60
CHAVE_DA_REGRA = "regraDeHorario"
ERROS_SEM_CONSULTA = {"pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"}
NOMES_DOS_MEIOS: dict[Meio, str] = {"carro": "de carro", "onibus": "de ônibus", "a-pe": "a pé"}


def parse_minutos(horario: str) -> int:
    horas, minutos = horario.split(":")
    return int(horas) * 60 + int(minutos)


def format_horario(minutos: int) -> str:
    return f"{minutos // 60:02d}:{minutos % 60:02d}"


def describe_regra_com_trajeto(trajetos: list[dict[str, Any]], destino: str, saida: str, meio: Meio | None) -> str:
    inicio = parse_minutos(saida)
    chegadas = sorted(
        (inicio + item["duracaoMinutos"], item["meio"])
        for item in trajetos
        if inicio + item["duracaoMinutos"] < MINUTOS_DO_DIA
    )
    alcance = "por nenhum meio" if meio is None else f"{NOMES_DOS_MEIOS[meio]}; os outros meios não foram consultados"
    if not chegadas:
        return f"Para {destino}: não dá para chegar hoje {alcance}."
    por_meio = "; ".join(
        f"{NOMES_DOS_MEIOS[item]}, servem as sessões com vagas que começam às {format_horario(chegada)} ou depois"
        for chegada, item in chegadas
    )
    return (
        f"Para {destino}: {por_meio}. Não ofereça as que começam antes das {format_horario(chegadas[0][0])}: "
        f"não dá tempo {alcance}."
    )


def describe_regra_sem_trajeto(destino: str, saida: str) -> str:
    limite = parse_minutos(saida) + FOLGA_SEM_TRAJETO_EM_MINUTOS
    nao_confirmadas = (
        "diga só que não foi possível confirmar se dá tempo. Não as chame de viáveis nem as ofereça como opção."
    )
    if limite >= MINUTOS_DO_DIA:
        return (
            f"O trajeto até {destino} não foi confirmado, e nenhuma sessão de hoje tem 2 horas de folga. "
            f"Não recomende nenhuma; sobre as que começam depois das {saida}, {nao_confirmadas}"
        )
    horario = format_horario(limite)
    return (
        f"O trajeto até {destino} não foi confirmado. Para esse destino, recomende só sessão com vagas que comece "
        f"às {horario} ou depois. Sobre as que começam entre {saida} e {horario}, {nao_confirmadas}"
    )


def add_regra_de_horario(resultado: str, destino: str, saida: str, meio: Meio | None) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" in conteudo:
        regra = describe_regra_com_trajeto(conteudo["dado"]["trajetos"], destino, saida, meio)
    elif conteudo["erro"]["tipo"] in ERROS_SEM_CONSULTA:
        return resultado
    else:
        regra = describe_regra_sem_trajeto(destino, saida)
    return json.dumps({**conteudo, CHAVE_DA_REGRA: regra}, ensure_ascii=False)


def get_inicio_minimo(resultado: str, saida: str) -> int | None:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" in conteudo:
        duracoes = [item["duracaoMinutos"] for item in conteudo["dado"]["trajetos"]]
        return parse_minutos(saida) + min(duracoes, default=MINUTOS_DO_DIA)
    if conteudo["erro"]["tipo"] in ERROS_SEM_CONSULTA:
        return None
    return parse_minutos(saida) + FOLGA_SEM_TRAJETO_EM_MINUTOS


def describe_regra_da_bilheteria(sessoes: list[tuple[int, str]], havia_sessao: bool, partida: int, saida: bool) -> str:
    if not sessoes:
        motivo = (
            f"Há sessões com vagas hoje, mas nenhuma começa depois das {format_horario(partida)}"
            if havia_sessao
            else "Não há sessão com vagas hoje para este pedido"
        )
        return f"{motivo}. Diga isso e sugira outro dia ou outra atração."
    regra = (
        f"As sessões que começam até as {format_horario(partida)} foram retiradas, porque não dão tempo. "
        "Não as ofereça; se o viajante perguntou por uma delas, diga só que não dá tempo."
    )
    if not saida:
        return regra
    inicio, atracao = sessoes[0]
    if inicio < partida + FOLGA_SEM_TRAJETO_EM_MINUTOS:
        return (
            f"{regra} A sessão das {format_horario(inicio)} de {atracao} começa menos de 2 horas depois da saída: "
            f"antes de responder, use comprar_trajeto com destino {atracao} e saida {format_horario(partida)}, sem "
            "perguntar se o viajante quer. Se ainda não souber o ponto de partida exato, pergunte só isso."
        )
    return f"{regra} Todas começam 2 horas ou mais depois da saída: dá tempo, e o trajeto não é necessário."


def add_regra_da_bilheteria(resultado: str, saida: str | None, agora: datetime) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" not in conteudo:
        return resultado
    local = agora.astimezone(ZoneInfo(FUSO_DO_DESTINO))
    dado = conteudo["dado"]
    de_hoje = dado["data"] == local.date().isoformat()
    minuto_atual = local.hour * 60 + local.minute
    partida = minuto_atual if saida is None else max(minuto_atual, parse_minutos(saida))
    atracoes = [
        {
            **atracao,
            "sessoes": [
                sessao for sessao in atracao["sessoes"] if de_hoje and parse_minutos(sessao["horario"]) > partida
            ],
        }
        for atracao in dado["atracoes"]
    ]
    sessoes = sorted(
        (parse_minutos(sessao["horario"]), atracao["id"]) for atracao in atracoes for sessao in atracao["sessoes"]
    )
    havia_sessao = any(atracao["sessoes"] for atracao in dado["atracoes"])
    regra = (
        describe_regra_da_bilheteria(sessoes, havia_sessao, partida, saida is not None)
        if de_hoje
        else "Estas vagas não são de hoje e foram retiradas. Diga que não foi possível confirmar as vagas de hoje."
    )
    return json.dumps({**conteudo, "dado": {**dado, "atracoes": atracoes}, CHAVE_DA_REGRA: regra}, ensure_ascii=False)
