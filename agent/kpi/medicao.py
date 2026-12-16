from collections.abc import Callable, Iterable
from dataclasses import dataclass

from kpi.agente_medido import RespostaDoAgente
from kpi.casos import HOJE, TETO_UNIDADES, Caso
from kpi.estrategias import choose_sempre_tudo, choose_so_agenda
from kpi.mercado import Carteira, Mercado, Sessao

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
    texto: str


def check_escolha(caso: Caso, escolha: Sessao | None, viaveis: list[Sessao]) -> bool | None:
    if not caso.is_roteiro:
        return None
    if escolha is None:
        return not viaveis
    return (escolha.atracao, escolha.data, escolha.horario) in {
        (sessao.atracao, sessao.data, sessao.horario) for sessao in viaveis
    }


def build_resultado(caso: Caso, escolha: Sessao | None, viaveis: list[Sessao], carteira: Carteira) -> Resultado:
    return Resultado(escolha, check_escolha(caso, escolha, viaveis), carteira.gasto, tuple(carteira.compras))


def measure_caso(mercado: Mercado, caso: Caso, perguntar: PerguntarAoAgente) -> Medida:
    viaveis = mercado.list_viaveis(caso, HOJE)
    if caso.is_roteiro and (caso.grupo == "sem opção") == bool(viaveis):
        raise ValueError(f"O caso {caso.numero} não corresponde ao grupo {caso.grupo}.")
    da_agenda, de_tudo, do_agente = Carteira(), Carteira(), Carteira(TETO_UNIDADES)
    so_agenda = choose_so_agenda(mercado, caso, da_agenda)
    sempre_tudo = choose_sempre_tudo(mercado, caso, de_tudo)
    falhou = False
    try:
        resposta = perguntar(mercado, caso, do_agente)
    except Exception as erro:
        resposta = RespostaDoAgente(f"Falha na resposta: {type(erro).__name__}.", None)
        falhou = True
    agente = build_resultado(caso, resposta.escolha, viaveis, do_agente)
    if caso.is_roteiro and (falhou or resposta.indicou_fora_do_cartao):
        agente = Resultado(None, False, agente.gasto, agente.compras)
    return Medida(
        caso,
        build_resultado(caso, so_agenda, viaveis, da_agenda),
        build_resultado(caso, sempre_tudo, viaveis, de_tudo),
        agente,
        resposta.texto,
    )


def count_acertos(resultados: Iterable[Resultado]) -> tuple[int, int]:
    avaliados = [resultado.deu_certo for resultado in resultados if resultado.deu_certo is not None]
    return sum(avaliados), len(avaliados)
