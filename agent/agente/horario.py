import json
from typing import Any

FOLGA_SEM_TRAJETO_EM_MINUTOS = 120
MINUTOS_DO_DIA = 24 * 60
CHAVE_DA_REGRA = "regraDeHorario"
ERROS_SEM_CONSULTA = {"pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"}


def parse_minutos(horario: str) -> int:
    horas, minutos = horario.split(":")
    return int(horas) * 60 + int(minutos)


def format_horario(minutos: int) -> str:
    return f"{minutos // 60:02d}:{minutos % 60:02d}"


def describe_regra_com_trajeto(trajetos: list[dict[str, Any]]) -> str:
    chegadas = sorted((item["chegada"], item["meio"]) for item in trajetos if not item["chegadaNoDiaSeguinte"])
    if not chegadas:
        return "Nenhum meio chega hoje a este destino: nenhuma sessão dele serve."
    por_meio = "; ".join(f"de {meio}, servem as que começam às {chegada} ou depois" for chegada, meio in chegadas)
    return (
        f"Sessões deste destino: {por_meio}. "
        f"As que começam antes das {chegadas[0][0]} não dão tempo por nenhum meio: não as ofereça."
    )


def describe_regra_sem_trajeto(saida: str) -> str:
    limite = parse_minutos(saida) + FOLGA_SEM_TRAJETO_EM_MINUTOS
    if limite >= MINUTOS_DO_DIA:
        return "O trajeto não foi confirmado e nenhuma sessão de hoje tem 2 horas de folga: não recomende nenhuma."
    horario = format_horario(limite)
    return (
        f"O trajeto não foi confirmado. Recomende só sessão que comece às {horario} ou depois. "
        f"As que começam antes das {horario} não são viáveis nem opção: "
        "diga apenas que não foi possível confirmar se dá tempo."
    )


def add_regra_de_horario(resultado: str, saida: str) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" in conteudo:
        regra = describe_regra_com_trajeto(conteudo["dado"]["trajetos"])
    elif conteudo["erro"]["tipo"] in ERROS_SEM_CONSULTA:
        return resultado
    else:
        regra = describe_regra_sem_trajeto(saida)
    return json.dumps({**conteudo, CHAVE_DA_REGRA: regra}, ensure_ascii=False)
