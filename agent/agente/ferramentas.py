import json
import re
import threading
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from strands import ToolContext, tool
from strands.types.tools import AgentTool

from agente.buyer import (
    BuyerIndisponivelError,
    BuyerNaoAlcancadoError,
    ClienteDoBuyer,
    Compra,
    CompraConcluida,
    CompraIncertaError,
    Recusa,
    ResumoDaTarefa,
    Rota,
)
from agente.dados import Meio, TipoDeAtracao, parse_dado
from agente.fornecedor import AVISO_DO_FORNECEDOR, build_erro_da_ferramenta, wrap_dado_do_fornecedor
from agente.horario import (
    FUSO_DO_DESTINO,
    FiltroDaBilheteria,
    add_regra_da_agenda,
    add_regra_da_bilheteria,
    add_regra_de_horario,
    format_horario,
    get_duracao_do_trajeto,
    parse_minutos,
)

CHAVE_DA_TAREFA = "tarefa_id"
CHAVE_DO_CACHE = "compras_da_conversa"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
UNIDADES_POR_USDC = Decimal(1_000_000)

FORMATOS: dict[str, re.Pattern[str]] = {
    "data": re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"),
    "de": re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"),
    "ate": re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"),
    "atracao": re.compile(r"^[a-z0-9-]{1,64}$"),
    "origem": re.compile(r"^[a-z0-9-]{1,64}$"),
    "destino": re.compile(r"^[a-z0-9-]{1,64}$"),
    "saida": re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$"),
}
PESSOAS_MAXIMAS = 999
VALOR_MAXIMO_CENTAVOS = 100_000_000
COMPRAS_NO_RESUMO_INCERTO = 5
ORIENTACAO_DO_TRAJETO = (
    "Nada foi pago. Chame comprar_trajeto de novo agora, com os ids da lista lugares (ou do catálogo, se ela estiver "
    "vazia) e saida em HH:MM. Não pergunte ao viajante sobre ids nem de qual lugar ele saiu, se ele já disse."
)
TRAJETO_ANTES_DAS_VAGAS = (
    "Nada foi pago. O trajeto só vale a pena depois de saber quais sessões de hoje têm vagas. Use primeiro "
    "comprar_bilheteria, com pessoas e saida, e siga a regraDeHorario: ela diz se precisa do trajeto e para qual "
    "destino. Se a bilheteria já foi recusada, responda sem o trajeto."
)


def find_parametro_invalido(consulta: dict[str, str | int | None]) -> str | None:
    for nome, valor in consulta.items():
        formato = FORMATOS.get(nome)
        if formato is not None and isinstance(valor, str) and not formato.fullmatch(valor):
            return nome
        if (
            nome == "pessoas"
            and valor is not None
            and (not isinstance(valor, int) or not 1 <= valor <= PESSOAS_MAXIMAS)
        ):
            return nome
    return None


class ComprasDaConversa:
    def __init__(self) -> None:
        self.trava = threading.Lock()
        self.resultados: dict[str, str | None] = {}
        self.por_chamada: dict[str, Compra] = {}
        self.pedidas: set[str] = set()
        self.saida: int | None = None
        self.pessoas: int | None = None
        self.valor_maximo_centavos: int | None = None
        self.duracoes: dict[str, int] = {}

    def save_saida(self, saida: str) -> None:
        minutos = parse_minutos(saida)
        if minutos != self.saida:
            self.saida = minutos
            self.duracoes.clear()


def format_usdc(unidades: str) -> str:
    return format((Decimal(unidades) / UNIDADES_POR_USDC).normalize(), "f")


def describe_compra(compra: Compra, saldo_disponivel: str | None, comprado_em: str) -> dict[str, Any]:
    descricao: dict[str, Any] = {
        "estado": compra.estado,
        "valorUsdc": format_usdc(compra.valor),
        "compradoEm": comprado_em,
    }
    if saldo_disponivel is not None:
        descricao["saldoDisponivelUsdc"] = format_usdc(saldo_disponivel)
    return descricao


def build_resultado_da_recusa(recusa: Recusa, comprado_em: str) -> str:
    extra: dict[str, Any] = {}
    if recusa.erro.tipo != "indisponivel":
        extra["motivo"] = recusa.erro.motivo
    if recusa.saldo_disponivel is not None:
        extra["saldoDisponivelUsdc"] = format_usdc(recusa.saldo_disponivel)
    if recusa.compra is not None:
        extra["compra"] = describe_compra(recusa.compra, None, comprado_em)
        if recusa.compra.estado != "liberada":
            extra["atencao"] = "Houve assinatura: o valor pode ter sido gasto. Não repita esta compra."
    if recusa.erro.mensagem_do_seller is not None:
        extra["mensagemDoSeller"] = {"aviso": AVISO_DO_FORNECEDOR, "texto": recusa.erro.mensagem_do_seller}
    return build_erro_da_ferramenta(recusa.erro.tipo, recusa.erro.mensagem, **extra)


def build_resultado_da_compra(rota: Rota, concluida: CompraConcluida, comprado_em: str) -> str:
    dado = parse_dado(rota, concluida.dado)
    compra = describe_compra(concluida, concluida.saldo_disponivel, comprado_em)
    if dado is None:
        return build_erro_da_ferramenta(
            "dado_invalido",
            "O dado comprado veio fora do formato esperado e foi descartado. Não repita esta compra.",
            compra=compra,
        )
    return wrap_dado_do_fornecedor(rota, dado, compra=compra)


def build_resultado_incerto(cliente: ClienteDoBuyer, tarefa_id: str, rota: Rota) -> str:
    extra: dict[str, Any] = {}
    try:
        resumo = cliente.get_resumo(tarefa_id)
    except BuyerIndisponivelError:
        resumo = None
    if isinstance(resumo, ResumoDaTarefa):
        extra["saldoDisponivelUsdc"] = format_usdc(resumo.disponivel)
        extra["comprasDaRota"] = [
            {"estado": compra.estado, "valorUsdc": format_usdc(compra.valor), "criadaEm": compra.criada_em}
            for compra in resumo.compras
            if compra.rota == rota
        ][-COMPRAS_NO_RESUMO_INCERTO:]
    return build_erro_da_ferramenta(
        "compra_incerta",
        "A resposta do buyer se perdeu depois do pedido: a compra pode ter sido paga. Não repita esta consulta.",
        **extra,
    )


def build_resultado_repetido(anterior: str) -> str:
    resultado: dict[str, Any] = json.loads(anterior)
    resultado.pop("saldoDisponivelUsdc", None)
    if isinstance(resultado.get("compra"), dict):
        resultado["compra"].pop("saldoDisponivelUsdc", None)
    resultado["repetida"] = (
        "Mesma consulta já feita nesta conversa; nada foi pago de novo. "
        "Estado e saldo são os daquele momento; os atuais estão no resumo da tarefa."
    )
    return json.dumps(resultado, ensure_ascii=False)


@dataclass(frozen=True)
class PedidoDeCompra:
    tarefa_id: str
    rota: Rota
    consulta: dict[str, str | int]
    comprado_em: str


def execute_compra(
    cliente: ClienteDoBuyer,
    pedido: PedidoDeCompra,
    registrar: Callable[[Compra], None],
) -> tuple[str, bool]:
    try:
        resultado = cliente.buy_informacao(pedido.tarefa_id, pedido.rota, pedido.consulta)
    except BuyerNaoAlcancadoError:
        return (
            build_erro_da_ferramenta("buyer_indisponivel", "Não foi possível falar com o buyer; nada foi comprado."),
            False,
        )
    except CompraIncertaError:
        return build_resultado_incerto(cliente, pedido.tarefa_id, pedido.rota), True
    compra = resultado if isinstance(resultado, CompraConcluida) else resultado.compra
    if compra is not None:
        registrar(compra)
    if isinstance(resultado, CompraConcluida):
        return build_resultado_da_compra(pedido.rota, resultado, pedido.comprado_em), True
    pago = resultado.compra is not None and resultado.compra.estado != "liberada"
    return build_resultado_da_recusa(resultado, pedido.comprado_em), pago


def build_chave(tarefa_id: str, rota: Rota, consulta: dict[str, str | int], agora: datetime) -> str:
    dia = agora.astimezone(ZoneInfo(FUSO_DO_DESTINO)).date().isoformat()
    return json.dumps([tarefa_id, rota, dia, consulta], sort_keys=True)


def has_vagas_de_hoje(estado: dict[str, Any], agora: datetime) -> bool:
    conversa = estado.get(CHAVE_DO_CACHE)
    tarefa_id = estado.get(CHAVE_DA_TAREFA)
    if not isinstance(conversa, ComprasDaConversa) or not isinstance(tarefa_id, str):
        return False
    with conversa.trava:
        resultado = conversa.resultados.get(build_chave(tarefa_id, "bilheteria", {}, agora))
    return resultado is not None and "dado" in json.loads(resultado)


def filter_meio(resultado: str, meio: Meio | None) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if meio is None or "dado" not in conteudo:
        return resultado
    trajetos = [item for item in conteudo["dado"]["trajetos"] if item["meio"] == meio]
    return json.dumps({**conteudo, "dado": {**conteudo["dado"], "trajetos": trajetos}}, ensure_ascii=False)


def run_compra(
    cliente: ClienteDoBuyer,
    contexto: ToolContext,
    rota: Rota,
    consulta: dict[str, str | int | None],
    agora: Callable[[], datetime],
) -> str:
    estado = contexto.invocation_state
    tarefa_id = estado.get(CHAVE_DA_TAREFA)
    conversa = estado.get(CHAVE_DO_CACHE)
    if not isinstance(tarefa_id, str) or not UUID.match(tarefa_id) or not isinstance(conversa, ComprasDaConversa):
        return build_erro_da_ferramenta("sem_tarefa", "Esta conversa não tem uma tarefa de compra configurada.")
    invalido = find_parametro_invalido(consulta)
    if invalido is not None:
        return build_erro_da_ferramenta("pedido_invalido", f"O parâmetro {invalido} está fora do formato esperado.")
    filtrada = {nome: valor for nome, valor in consulta.items() if valor is not None}
    chave = build_chave(tarefa_id, rota, filtrada, agora())
    with conversa.trava:
        if chave in conversa.resultados:
            anterior = conversa.resultados[chave]
            if anterior is None:
                return build_erro_da_ferramenta(
                    "compra_em_andamento", "A mesma consulta já está sendo comprada. Não repita; espere o resultado."
                )
            return build_resultado_repetido(anterior)
        conversa.resultados[chave] = None
    chamada = contexto.tool_use["toolUseId"]
    guardar: str | None = build_erro_da_ferramenta(
        "compra_incerta", "A compra foi interrompida: pode ter sido paga. Não repita esta consulta."
    )
    try:
        conversa.pedidas.add(chamada)
        saida, pago = execute_compra(
            cliente,
            PedidoDeCompra(tarefa_id, rota, filtrada, agora().isoformat(timespec="seconds")),
            lambda compra: conversa.por_chamada.update({chamada: compra}),
        )
        guardar = saida if pago else None
        return saida
    finally:
        with conversa.trava:
            if guardar is None:
                del conversa.resultados[chave]
            else:
                conversa.resultados[chave] = guardar


def parse_id(nome: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", nome).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", "-", sem_acento.strip().lower())


def add_orientacao_do_trajeto(resultado: str, list_lugares: Callable[[], list[dict[str, str]]]) -> str:
    conteudo: dict[str, Any] = json.loads(resultado)
    if conteudo.get("erro", {}).get("tipo") not in ("pedido_invalido", "consulta_recusada"):
        return resultado
    orientacao = {"orientacao": ORIENTACAO_DO_TRAJETO, "aviso": AVISO_DO_FORNECEDOR, "lugares": list_lugares()}
    return json.dumps({**conteudo, **orientacao}, ensure_ascii=False)


def create_ferramentas_de_compra(
    cliente: ClienteDoBuyer,
    agora: Callable[[], datetime] = lambda: datetime.now(UTC),
    list_lugares: Callable[[], list[dict[str, str]]] = list,
) -> list[AgentTool]:
    @tool(name="comprar_agenda", context=True)
    def comprar_agenda(
        tool_context: ToolContext,
        data: str | None = None,
        de: str | None = None,
        ate: str | None = None,
        tipo: TipoDeAtracao | None = None,
    ) -> str:
        """Compra a agenda (0,01 USDC): sessões e preço base por pessoa de cada atração, por data, sem vagas.

        Args:
            data: Um dia da cobertura (AAAA-MM-DD). Use data ou o intervalo de e ate, nunca os dois.
            de: Início do intervalo (AAAA-MM-DD), junto com ate.
            ate: Fim do intervalo (AAAA-MM-DD), junto com de.
            tipo: Tipo de atração.
        """
        if (data is None) == (de is None or ate is None) or (data is not None and (de or ate)):
            return build_erro_da_ferramenta("pedido_invalido", "Informe data ou o intervalo de e ate, nunca os dois.")
        consulta: dict[str, str | int | None] = {"data": data, "de": de, "ate": ate, "tipo": tipo}
        return add_regra_da_agenda(run_compra(cliente, tool_context, "agenda", consulta, agora))

    @tool(name="comprar_bilheteria", context=True)
    def comprar_bilheteria(
        tool_context: ToolContext,
        atracao: str | None = None,
        tipo: TipoDeAtracao | None = None,
        pessoas: int | None = None,
        saida: str | None = None,
        valor_maximo_centavos: int | None = None,
    ) -> str:
        """Compra a bilheteria (0,03 USDC): sessões de hoje com preço final por pessoa e vagas no momento.
        Uma compra traz todos os passeios de hoje: chamar de novo com outro tipo, atração ou grupo não paga de novo.

        Args:
            atracao: Id de uma atração (ver lugares no catálogo), se o viajante quer só ela. Não use junto com tipo.
            tipo: Tipo de atração, se o viajante escolheu um. Sem atracao nem tipo, vêm todos os passeios de hoje.
            pessoas: Tamanho do grupo, de 1 a 999; só vêm sessões com vagas para todos.
            saida: Horário em que o viajante sai para o passeio (HH:MM), se ele disse. Não vai para o fornecedor.
            valor_maximo_centavos: Máximo que o viajante quer gastar com o grupo todo, em centavos, se ele disse
                (R$ 120 é 12000). Só vêm sessões que cabem nele. Não vai para o fornecedor.
        """
        if atracao is not None and tipo is not None:
            return build_erro_da_ferramenta("pedido_invalido", "Informe atracao ou tipo, nunca os dois.")
        invalido = find_parametro_invalido({"atracao": atracao, "tipo": tipo, "pessoas": pessoas, "saida": saida})
        if invalido is not None:
            return build_erro_da_ferramenta("pedido_invalido", f"O parâmetro {invalido} está fora do formato esperado.")
        if valor_maximo_centavos is not None and not 1 <= valor_maximo_centavos <= VALOR_MAXIMO_CENTAVOS:
            return build_erro_da_ferramenta(
                "pedido_invalido", "O parâmetro valor_maximo_centavos está fora do formato esperado."
            )
        resultado = run_compra(cliente, tool_context, "bilheteria", {}, agora)
        conversa = tool_context.invocation_state.get(CHAVE_DO_CACHE)
        if isinstance(conversa, ComprasDaConversa):
            conversa.pessoas = pessoas = pessoas or conversa.pessoas
            conversa.valor_maximo_centavos = valor_maximo_centavos = (
                valor_maximo_centavos or conversa.valor_maximo_centavos
            )
            if saida is not None:
                conversa.save_saida(saida)
            elif conversa.saida is not None:
                saida = format_horario(conversa.saida)
        filtro = FiltroDaBilheteria(atracao, tipo, pessoas, valor_maximo_centavos)
        return add_regra_da_bilheteria(resultado, saida, agora(), filtro)

    @tool(name="comprar_trajeto", context=True)
    def comprar_trajeto(
        tool_context: ToolContext,
        origem: str,
        destino: str,
        saida: str,
        meio: Meio | None = None,
    ) -> str:
        """Compra o tempo de trajeto (0,02 USDC): duração e hora de chegada entre dois lugares, por meio.
        Só funciona depois de comprar_bilheteria. Uma compra traz todos os meios: mudar o meio não paga de novo.

        Args:
            origem: Id do lugar de onde o viajante sai. Qualquer lugar do catálogo serve, inclusive uma atração.
            destino: Id do lugar de chegada: atração ou ponto de partida.
            saida: Horário de saída (HH:MM), no fuso America/Sao_Paulo.
            meio: Meio de transporte; sem ele, vêm todos os disponíveis.
        """
        origem, destino = parse_id(origem), parse_id(destino)
        if origem == destino:
            return build_erro_da_ferramenta("pedido_invalido", "Origem e destino precisam ser lugares diferentes.")
        consulta: dict[str, str | int | None] = {"origem": origem, "destino": destino, "saida": saida}
        if find_parametro_invalido(consulta) is None and not has_vagas_de_hoje(tool_context.invocation_state, agora()):
            return build_erro_da_ferramenta("pedido_invalido", TRAJETO_ANTES_DAS_VAGAS)
        resultado = filter_meio(run_compra(cliente, tool_context, "mobilidade", consulta, agora), meio)
        conversa = tool_context.invocation_state.get(CHAVE_DO_CACHE)
        duracao = get_duracao_do_trajeto(resultado)
        if isinstance(conversa, ComprasDaConversa) and duracao is not None:
            conversa.save_saida(saida)
            conversa.duracoes[destino] = duracao
        return add_orientacao_do_trajeto(add_regra_de_horario(resultado, destino, saida, meio), list_lugares)

    return [comprar_agenda, comprar_bilheteria, comprar_trajeto]
