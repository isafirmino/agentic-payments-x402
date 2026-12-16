from kpi.casos import HOJE, Caso
from kpi.mercado import Carteira, Mercado, Sessao


def choose_so_agenda(mercado: Mercado, caso: Caso, carteira: Carteira) -> Sessao | None:
    carteira.compras.append("agenda")
    for sessao in mercado.list_agenda(caso.data):
        if sessao.tipo == caso.tipo and (caso.data != HOJE or sessao.horario > caso.saida):
            return sessao
    return None


def choose_sempre_tudo(mercado: Mercado, caso: Caso, carteira: Carteira) -> Sessao | None:
    carteira.compras.extend(["agenda", "bilheteria"])
    sessoes = mercado.list_bilheteria() if caso.data == HOJE else mercado.list_agenda(caso.data)
    destinos: set[str] = set()
    for sessao in sessoes:
        if sessao.tipo != caso.tipo or not is_candidata(caso, sessao):
            continue
        if sessao.atracao not in destinos:
            destinos.add(sessao.atracao)
            carteira.compras.append("mobilidade")
        if mercado.is_viavel(caso, sessao):
            return sessao
    if not destinos:
        carteira.compras.append("mobilidade")
    return None


def is_candidata(caso: Caso, sessao: Sessao) -> bool:
    if caso.orcamento_centavos is not None and sessao.preco_centavos * caso.pessoas > caso.orcamento_centavos:
        return False
    return sessao.vagas is None or (sessao.vagas >= caso.pessoas and sessao.horario > caso.saida)
