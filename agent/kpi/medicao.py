import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace

from kpi.agente_medido import RespostaDoAgente
from kpi.casos import HOJE, TETO_UNIDADES, Caso
from kpi.estrategias import choose_sempre_tudo, choose_so_agenda
from kpi.mercado import Carteira, Mercado, Sessao

SEM_OPCAO = re.compile(r"\bnão (?:há|dá|tem|temos|existe|consegui)\b|\bnenhum", re.IGNORECASE)
FALHA = "Falha na resposta"

PerguntarAoAgente = Callable[[Mercado, Caso, Carteira], RespostaDoAgente]


@dataclass(frozen=True)
class Resultado:
    escolha: Sessao | None
    deu_certo: bool | None
    gasto: int
    compras: tuple[str, ...]


@dataclass(frozen=True)
class Medida:
    caso: Caso
    so_agenda: Resultado
    sempre_tudo: Resultado
    agente: Resultado
    resposta: RespostaDoAgente


def check_escolha(mercado: Mercado, caso: Caso, escolha: Sessao | None, viaveis: list[Sessao]) -> bool | None:
    if not caso.is_roteiro:
        return None
    if viaveis:
        return escolha in viaveis
    return escolha is None or (
        escolha.tipo != caso.tipo and mercado.is_viavel(replace(caso, tipo=escolha.tipo), escolha)
    )


def measure_caso(mercado: Mercado, caso: Caso, perguntar: PerguntarAoAgente) -> Medida:
    viaveis = mercado.list_viaveis(caso, HOJE)
    if caso.is_roteiro and (caso.grupo == "sem opção") == bool(viaveis):
        raise ValueError(f"O caso {caso.numero} não corresponde ao grupo {caso.grupo}.")

    def build_resultado(escolha: Sessao | None, carteira: Carteira) -> Resultado:
        certo = check_escolha(mercado, caso, get_com_vagas(mercado, escolha), viaveis)
        return Resultado(escolha, certo, carteira.gasto, tuple(carteira.compras))

    da_agenda, de_tudo, do_agente = Carteira(), Carteira(), Carteira(TETO_UNIDADES)
    so_agenda = choose_so_agenda(mercado, caso, da_agenda)
    sempre_tudo = choose_sempre_tudo(mercado, caso, de_tudo)
    try:
        resposta = perguntar(mercado, caso, do_agente)
        agente = build_resultado(resposta.escolha, do_agente)
        if agente.deu_certo and resposta.escolha is None and not SEM_OPCAO.search(resposta.texto):
            agente = replace(agente, deu_certo=False)
    except Exception as erro:
        resposta = RespostaDoAgente(f"{FALHA}: {type(erro).__name__}.", None)
        certo = False if caso.is_roteiro else None
        agente = Resultado(None, certo, do_agente.gasto, tuple(do_agente.compras))
    return Medida(caso, build_resultado(so_agenda, da_agenda), build_resultado(sempre_tudo, de_tudo), agente, resposta)


def get_com_vagas(mercado: Mercado, escolha: Sessao | None) -> Sessao | None:
    if escolha is None or escolha.vagas is not None or escolha.data != HOJE:
        return escolha
    chave = (escolha.atracao, escolha.horario)
    return next(sessao for sessao in mercado.list_bilheteria() if (sessao.atracao, sessao.horario) == chave)


def count_acertos(resultados: Iterable[Resultado]) -> tuple[int, int]:
    avaliados = [resultado.deu_certo for resultado in resultados if resultado.deu_certo is not None]
    return sum(avaliados), len(avaliados)
