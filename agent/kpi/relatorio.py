from collections.abc import Callable, Sequence

from kpi.casos import HOJE
from kpi.medicao import Medida, Resultado, count_acertos

ESTRATEGIAS: tuple[tuple[str, Callable[[Medida], Resultado]], ...] = (
    ("Só agenda", lambda medida: medida.so_agenda),
    ("Sempre tudo", lambda medida: medida.sempre_tudo),
    ("Agente", lambda medida: medida.agente),
)


def format_usdc(unidades: int) -> str:
    return f"{unidades // 1_000_000},{unidades % 1_000_000 // 10_000:02d}"


def format_resultado(resultado: Resultado) -> str:
    if resultado.deu_certo is None:
        return f"fora do KPI · {format_usdc(resultado.gasto)}"
    escolha = resultado.escolha
    descricao = "nenhuma sessão" if escolha is None else f"{escolha.nome}, {escolha.horario}"
    return f"{'certo' if resultado.deu_certo else 'errado'} · {descricao} · {format_usdc(resultado.gasto)}"


def build_linha(celulas: list[str]) -> str:
    return f"| {' | '.join(celulas)} |"


def build_resumo(rodadas: Sequence[Sequence[Medida]]) -> list[str]:
    cabecalho = ["Estratégia", "Roteiros que dão certo", "KPI", "Gasto por rodada (USDC)"]
    linhas = [build_linha(cabecalho), build_linha(["---"] * len(cabecalho))]
    for nome, read_resultado in ESTRATEGIAS:
        resultados = [read_resultado(medida) for medidas in rodadas for medida in medidas]
        certos, total = count_acertos(resultados)
        percentual = f"{(certos * 100 + total // 2) // total}%" if total else "sem roteiro"
        gasto = format_usdc(sum(resultado.gasto for resultado in resultados) // len(rodadas))
        linhas.append(build_linha([nome, f"{certos} de {total}", percentual, gasto]))
    return linhas


def build_acertos(rodadas: Sequence[Sequence[Medida]]) -> str:
    acertos = [count_acertos(medida.agente for medida in medidas) for medidas in rodadas]
    return ", ".join(f"{certos} de {total}" for certos, total in acertos)


def build_rodada(numero: int, medidas: Sequence[Medida]) -> list[str]:
    cabecalho = ["Nº", "Grupo", "Pedido", *(nome for nome, _ in ESTRATEGIAS)]
    linhas = [f"## Rodada {numero}", "", build_linha(cabecalho), build_linha(["---"] * len(cabecalho))]
    for medida in medidas:
        resultados = [format_resultado(read_resultado(medida)) for _, read_resultado in ESTRATEGIAS]
        linhas.append(build_linha([str(medida.caso.numero), medida.caso.grupo, medida.caso.pedido, *resultados]))
    linhas += ["", f"### Respostas do agente na rodada {numero}", ""]
    for medida in medidas:
        passos = ", ".join(medida.resposta.passos) or "nenhum"
        cartao = "sim" if medida.resposta.cartao else "não"
        citacao = "\n".join(f"> {linha}".rstrip() for linha in medida.resposta.texto.splitlines()) or "> (sem texto)"
        titulo = f"#### Caso {medida.caso.numero} (rodada {numero})"
        linhas += [titulo, "", f"Passos: {passos}. Cartão de reserva: {cartao}.", "", citacao, ""]
    return linhas


def build_relatorio(rodadas: Sequence[Sequence[Medida]], modelo: str, medido_em: str) -> str:
    linhas = [
        "# Resultado do KPI",
        "",
        f"Medido em {medido_em}, com o modelo `{modelo}`. Arquivo gerado por `python -m kpi.medir`; não edite à mão.",
        "",
        f"Dados do seller do dia {HOJE}, com pagamento simulado pelos preços reais das rotas. "
        "O método está no [ADR 0024](../adr/0024-medir-o-kpi-com-pagamento-simulado.md).",
        "",
        "## Resumo",
        "",
        *build_resumo(rodadas),
        "",
        f"Rodadas: {len(rodadas)}. Acertos do agente em cada uma: {build_acertos(rodadas)}.",
        "",
    ]
    for numero, medidas in enumerate(rodadas, start=1):
        linhas += build_rodada(numero, medidas)
    return "\n".join(linhas).rstrip() + "\n"
