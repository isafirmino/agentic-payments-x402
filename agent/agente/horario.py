import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from agente.dados import Meio

FUSO_DO_DESTINO = "America/Sao_Paulo"
FOLGA_SEM_TRAJETO_EM_MINUTOS = 120
MINUTOS_DO_DIA = 24 * 60
REGRA_DO_VALOR_MAXIMO = (
    "As sessões em que o total do grupo passa do valor que o viajante quer gastar já foram retiradas: não as ofereça."
)
REGRA_DA_AGENDA = (
    "A agenda não traz vagas: não diga quantas vagas há nem que há vagas. O preço é o preço base por pessoa. "
    "Se a data for outra, diga que as vagas só podem ser confirmadas no próprio dia."
)
AVISO_DE_OUTRAS_ATRACOES = (
    "Essas horas de chegada valem só para esse destino: ao falar de outra atração, não diga hora de chegada."
)
LEMBRETE_DO_CARTAO = (
    "Se for recomendar uma sessão de hoje, chame indicar_passeio com ela antes de escrever; se der sessao_invalida, "
    "chame de novo com a sessão que você escolher no lugar."
)
CHAVE_DA_REGRA = "regraDeHorario"
ERROS_SEM_CONSULTA = {"pedido_invalido", "consulta_recusada", "sem_tarefa", "compra_em_andamento"}
NOMES_DOS_MEIOS: dict[Meio, str] = {"carro": "de carro", "onibus": "de ônibus", "a-pe": "a pé"}


DIAS_DA_SEMANA = (
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
    "domingo",
)


def describe_dia(dia: date) -> str:
    return f"{DIAS_DA_SEMANA[dia.weekday()]}, {dia.isoformat()}"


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
        f"não dá tempo {alcance}.{describe_outras_atracoes(inicio)} {LEMBRETE_DO_CARTAO}"
    )


def describe_outras_atracoes(partida: int) -> str:
    limite = partida + FOLGA_SEM_TRAJETO_EM_MINUTOS
    if limite >= MINUTOS_DO_DIA:
        return f" {AVISO_DE_OUTRAS_ATRACOES}"
    return (
        f" {AVISO_DE_OUTRAS_ATRACOES} Nelas, recomende só as sessões que começam às {format_horario(limite)} ou "
        "depois, dizendo que dá tempo, sem comprar outro trajeto."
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
        f"às {horario} ou depois. Sobre as que começam entre {saida} e {horario}, {nao_confirmadas} "
        f"{LEMBRETE_DO_CARTAO}"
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


def add_regra_da_agenda(resultado: str) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" not in conteudo:
        return resultado
    return json.dumps({**conteudo, CHAVE_DA_REGRA: REGRA_DA_AGENDA}, ensure_ascii=False)


def get_duracao_do_trajeto(resultado: str) -> int | None:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" in conteudo:
        return min((int(item["duracaoMinutos"]) for item in conteudo["dado"]["trajetos"]), default=MINUTOS_DO_DIA)
    if conteudo["erro"]["tipo"] in ERROS_SEM_CONSULTA:
        return None
    return FOLGA_SEM_TRAJETO_EM_MINUTOS


@dataclass(frozen=True)
class FiltroDaBilheteria:
    atracao: str | None = None
    tipo: str | None = None
    pessoas: int | None = None
    valor_maximo_centavos: int | None = None

    def has_atracao(self, item: dict[str, Any]) -> bool:
        return self.atracao in (None, item["id"]) and self.tipo in (None, item["tipo"])

    def has_sessao(self, item: dict[str, Any]) -> bool:
        pessoas = self.pessoas or 1
        cabe = self.valor_maximo_centavos is None or item["precoFinalCentavos"] * pessoas <= self.valor_maximo_centavos
        return bool(item["vagas"] >= pessoas and cabe)


SEM_FILTRO = FiltroDaBilheteria()


def list_sessoes(atracoes: list[dict[str, Any]]) -> list[tuple[int, str]]:
    return sorted(
        (parse_minutos(sessao["horario"]), atracao["id"]) for atracao in atracoes for sessao in atracao["sessoes"]
    )


def describe_falta_de_sessao(havia_sessao: bool, partida: int) -> str:
    if havia_sessao:
        return f"Há sessões com vagas hoje, mas nenhuma começa depois das {format_horario(partida)}"
    return "Não há sessão com vagas hoje para este pedido"


def describe_dia_sem_opcao(havia_sessao: bool, partida: int, amanha: date) -> str:
    return (
        f"{describe_falta_de_sessao(havia_sessao, partida)}, em nenhum tipo de passeio. Antes de responder, use "
        f"comprar_agenda com data {amanha.isoformat()}. Diga que hoje não há mais opção e ofereça no máximo três "
        f"passeios de amanhã ({describe_dia(amanha)}), com horário "
        "e preço base, avisando que as vagas só podem ser confirmadas no próprio dia."
    )


def describe_regra_da_bilheteria(sessoes: list[tuple[int, str]], partida: int, saida: bool) -> str:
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
            "perguntar se o viajante quer. A origem é o lugar de onde o viajante disse que sai, mesmo que seja uma "
            "atração; só pergunte se ele não disse."
        )
    return (
        f"{regra} Todas começam 2 horas ou mais depois da saída: dá tempo. "
        "Não compre o trajeto nem diga hora de chegada. "
        f"{LEMBRETE_DO_CARTAO}"
    )


def add_regra_da_bilheteria(
    resultado: str, saida: str | None, agora: datetime, filtro: FiltroDaBilheteria = SEM_FILTRO
) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if "dado" not in conteudo:
        return resultado
    local = agora.astimezone(ZoneInfo(FUSO_DO_DESTINO))
    dado = conteudo["dado"]
    de_hoje = dado["data"] == local.date().isoformat()
    minuto_atual = local.hour * 60 + local.minute
    partida = minuto_atual if saida is None else max(minuto_atual, parse_minutos(saida))
    com_vagas = [
        {**atracao, "sessoes": [item for item in atracao["sessoes"] if filtro.has_sessao(item)]}
        for atracao in dado["atracoes"]
    ]
    a_tempo = [
        {
            **atracao,
            "sessoes": [item for item in atracao["sessoes"] if de_hoje and parse_minutos(item["horario"]) > partida],
        }
        for atracao in com_vagas
    ]
    pedidas = [atracao for atracao in a_tempo if filtro.has_atracao(atracao)]
    if not de_hoje:
        regra = "Estas vagas não são de hoje e foram retiradas. Diga que não foi possível confirmar as vagas de hoje."
    elif list_sessoes(pedidas):
        regra = describe_regra_da_bilheteria(list_sessoes(pedidas), partida, saida is not None)
    elif list_sessoes(a_tempo):
        havia_sessao = any(atracao["sessoes"] for atracao in com_vagas if filtro.has_atracao(atracao))
        pedidas = [atracao for atracao in a_tempo if atracao["sessoes"]]
        regra = (
            f"{describe_falta_de_sessao(havia_sessao, partida)}, no que o viajante pediu. O dado traz os outros "
            "passeios de hoje: diga em uma frase que o pedido não dá e já recomende um deles, sem perguntar qual tipo "
            f"ele prefere. {describe_regra_da_bilheteria(list_sessoes(pedidas), partida, saida is not None)}"
        )
    else:
        amanha = local.date() + timedelta(days=1)
        regra = describe_dia_sem_opcao(bool(list_sessoes(com_vagas)), partida, amanha)
    if filtro.valor_maximo_centavos is not None:
        regra = f"{REGRA_DO_VALOR_MAXIMO} {regra}"
    pessoas = dado["pessoas"] if filtro.pessoas is None else filtro.pessoas
    entregue = {**dado, "pessoas": pessoas, "atracoes": pedidas}
    return json.dumps({**conteudo, "dado": entregue, CHAVE_DA_REGRA: regra}, ensure_ascii=False)
