import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from strands import ToolContext, tool
from strands.types.tools import AgentTool

from agente.ferramentas import CHAVE_DO_CACHE, PESSOAS_MAXIMAS, ComprasDaConversa
from agente.fornecedor import build_erro_da_ferramenta
from agente.horario import FOLGA_SEM_TRAJETO_EM_MINUTOS, FUSO_DO_DESTINO, parse_minutos
from agente.recomendacao import parse_recomendacao

CHAVE_DO_PASSEIO = "passeio_da_conversa"


@dataclass
class PasseioDaConversa:
    saldo_centavos: int | None = None
    oferta: dict[str, Any] | None = None


def format_reais(centavos: int) -> str:
    inteiro = f"{centavos // 100:,}".replace(",", ".")
    return f"R$ {inteiro},{centavos % 100:02d}"


def list_sessoes_de_hoje(compras: ComprasDaConversa, hoje: str) -> Iterator[tuple[dict[str, Any], dict[str, Any]]]:
    with compras.trava:
        resultados = [valor for valor in compras.resultados.values() if valor is not None]
    for valor in reversed(resultados):
        conteudo = json.loads(valor)
        dado = conteudo.get("dado")
        if conteudo.get("fonte") != "bilheteria" or not isinstance(dado, dict) or dado["data"] != hoje:
            continue
        for atracao in dado["atracoes"]:
            for sessao in atracao["sessoes"]:
                yield atracao, sessao


def has_tempo(compras: ComprasDaConversa, atracao: str, inicio: int, minuto_atual: int) -> bool:
    if compras.saida is None:
        return inicio > minuto_atual
    duracao = compras.duracoes.get(atracao, FOLGA_SEM_TRAJETO_EM_MINUTOS)
    return inicio > minuto_atual and inicio >= max(minuto_atual, compras.saida) + duracao


def find_sessao(compras: ComprasDaConversa, atracao: str, horario: str, agora: datetime) -> dict[str, Any] | None:
    local = agora.astimezone(ZoneInfo(FUSO_DO_DESTINO))
    hoje = local.date().isoformat()
    for item, sessao in list_sessoes_de_hoje(compras, hoje):
        if item["id"] == atracao and sessao["horario"] == horario:
            if not has_tempo(compras, atracao, parse_minutos(horario), local.hour * 60 + local.minute):
                return None
            return {
                "atracao": atracao,
                "nome": item["nome"],
                "data": hoje,
                "horario": horario,
                "vagas": sessao["vagas"],
                "precoPorPessoaCentavos": sessao["precoFinalCentavos"],
            }
    return None


def show_cartao(
    passeio: PasseioDaConversa, saldo: int, sessao: dict[str, Any] | None, pessoas: int, orcamento: int | None = None
) -> str:
    passeio.oferta = None
    if sessao is None:
        return build_erro_da_ferramenta(
            "sessao_invalida", "Essa sessão não está entre as vagas de hoje ou não dá tempo de chegar."
        )
    if not 1 <= pessoas <= PESSOAS_MAXIMAS:
        return build_erro_da_ferramenta("pedido_invalido", "O parâmetro pessoas está fora do formato esperado.")
    if sessao["vagas"] < pessoas:
        return build_erro_da_ferramenta("sem_vagas", "Não há vagas para esse grupo nessa sessão.")
    total = pessoas * sessao["precoPorPessoaCentavos"]
    if orcamento is not None and total > orcamento:
        return build_erro_da_ferramenta(
            "acima_do_valor_maximo",
            f"O total é {format_reais(total)} e o viajante quer gastar até {format_reais(orcamento)}.",
        )
    if total > saldo:
        return build_erro_da_ferramenta(
            "saldo_insuficiente",
            f"O total é {format_reais(total)} e o saldo do viajante é {format_reais(saldo)}.",
        )
    passeio.oferta = {**sessao, "pessoas": pessoas}
    return json.dumps({"cartao": "mostrado", "total": format_reais(total)}, ensure_ascii=False)


def show_cartao_do_texto(passeio: PasseioDaConversa, compras: ComprasDaConversa, texto: str, agora: datetime) -> None:
    if passeio.saldo_centavos is None or compras.pessoas is None:
        return
    hoje = agora.astimezone(ZoneInfo(FUSO_DO_DESTINO)).date().isoformat()
    nomes = {atracao["id"]: atracao["nome"] for atracao, _ in list_sessoes_de_hoje(compras, hoje)}
    atracao, horario = parse_recomendacao(texto, nomes) or (None, "")
    atual = passeio.oferta and (passeio.oferta["atracao"], passeio.oferta["horario"])
    if atracao is not None and (atracao, horario) != atual:
        sessao = find_sessao(compras, atracao, horario, agora)
        show_cartao(passeio, passeio.saldo_centavos, sessao, compras.pessoas, compras.valor_maximo_centavos)


def create_indicar_passeio(agora: Callable[[], datetime] = lambda: datetime.now(UTC)) -> AgentTool:
    @tool(name="indicar_passeio", context=True)
    def indicar_passeio(tool_context: ToolContext, atracao: str, horario: str, pessoas: int) -> str:
        """Mostra ao viajante um cartão com o botão Reservar, para uma sessão de hoje. Grátis; não reserva nada.

        Args:
            atracao: Id da atração, como veio na bilheteria.
            horario: Início da sessão (HH:MM), como veio na bilheteria.
            pessoas: Tamanho do grupo.
        """
        compras = tool_context.invocation_state.get(CHAVE_DO_CACHE)
        passeio = tool_context.invocation_state.get(CHAVE_DO_PASSEIO)
        if (
            not isinstance(compras, ComprasDaConversa)
            or not isinstance(passeio, PasseioDaConversa)
            or passeio.saldo_centavos is None
        ):
            return build_erro_da_ferramenta(
                "indicacao_indisponivel", "Não é possível mostrar o cartão de reserva nesta conversa."
            )
        sessao = find_sessao(compras, atracao, horario, agora())
        return show_cartao(passeio, passeio.saldo_centavos, sessao, pessoas, compras.valor_maximo_centavos)

    return indicar_passeio
