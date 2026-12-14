import time
import unicodedata
from collections.abc import Callable
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Self

import httpx
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)
from strands import tool
from strands.types.tools import AgentTool

from agente.fornecedor import build_erro_da_ferramenta, wrap_dado_do_fornecedor

PRAZO_TOTAL_SEGUNDOS = 10.0
PRAZO_POR_OPERACAO = httpx.Timeout(5.0)
TAMANHO_MAXIMO_BYTES = 64 * 1024
CATEGORIAS_PROIBIDAS = frozenset({"Cc", "Cf", "Co", "Cs", "Cn", "Zl", "Zp"})
UNIDADES_POR_USDC = Decimal(1_000_000)


def check_texto_visivel(texto: str) -> str:
    if any(unicodedata.category(caractere) in CATEGORIAS_PROIBIDAS for caractere in texto):
        raise ValueError("texto com caractere de controle ou invisível")
    return texto


def check_data(texto: str) -> str:
    date.fromisoformat(texto)
    return texto


Identificador = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]
Data = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"), AfterValidator(check_data)]
TextoCurto = Annotated[str, StringConstraints(max_length=80), AfterValidator(check_texto_visivel)]
TextoLongo = Annotated[str, StringConstraints(max_length=300), AfterValidator(check_texto_visivel)]
Fuso = Annotated[str, StringConstraints(pattern=r"^[A-Za-z_]{1,30}/[A-Za-z_]{1,30}$")]


class Modelo(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True, populate_by_name=True)


class Preco(Modelo):
    usdc: Annotated[str, StringConstraints(pattern=r"^[0-9]\.[0-9]{1,6}$")]
    unidades: int = Field(ge=0, le=1_000_000)

    @model_validator(mode="after")
    def check_mesmo_valor(self) -> Self:
        if Decimal(self.usdc) * UNIDADES_POR_USDC != self.unidades:
            raise ValueError("usdc e unidades não são o mesmo preço")
        return self


class Intervalo(Modelo):
    de: Data
    ate: Data

    @model_validator(mode="after")
    def check_ordem(self) -> Self:
        if self.de > self.ate:
            raise ValueError("intervalo invertido")
        return self


class Cobertura(Modelo):
    tipos: list[Identificador] = Field(max_length=20)
    tipos_nao_cobertos: list[Identificador] = Field(alias="tiposNaoCobertos", max_length=20)
    datas: Intervalo | None


class Oferta(Modelo):
    id: Literal["agenda", "bilheteria", "mobilidade"]
    preco: Preco
    descricao: TextoLongo
    atualizacao: TextoCurto
    cobertura: Cobertura


class Lugar(Modelo):
    id: Identificador
    nome: TextoCurto
    tipo: Identificador


class Catalogo(Modelo):
    simulado: bool
    fuso: Fuso
    ofertas: list[Oferta] = Field(min_length=1, max_length=3)
    lugares: list[Lugar] = Field(max_length=50)

    @model_validator(mode="after")
    def check_ids_unicos(self) -> Self:
        if len({oferta.id for oferta in self.ofertas}) != len(self.ofertas):
            raise ValueError("oferta repetida")
        if len({lugar.id for lugar in self.lugares}) != len(self.lugares):
            raise ValueError("lugar repetido")
        return self


class CatalogoIndisponivelError(Exception):
    pass


def read_corpo_limitado(resposta: httpx.Response, prazo: float, relogio: Callable[[], float]) -> bytes:
    if resposta.headers.get("content-encoding", "identity").lower() != "identity":
        raise CatalogoIndisponivelError("O catálogo veio comprimido, e só é aceito sem compressão.")
    if int(resposta.headers.get("content-length", "0") or "0") > TAMANHO_MAXIMO_BYTES:
        raise CatalogoIndisponivelError("O catálogo passou do tamanho máximo aceito.")
    partes: list[bytes] = []
    tamanho = 0
    for parte in resposta.iter_raw():
        tamanho += len(parte)
        if tamanho > TAMANHO_MAXIMO_BYTES:
            raise CatalogoIndisponivelError("O catálogo passou do tamanho máximo aceito.")
        if relogio() > prazo:
            raise CatalogoIndisponivelError("O seller demorou demais para entregar o catálogo.")
        partes.append(parte)
    return b"".join(partes)


def fetch_catalogo(
    url_do_seller: str,
    cliente: httpx.Client,
    relogio: Callable[[], float] = time.monotonic,
) -> Catalogo:
    prazo = relogio() + PRAZO_TOTAL_SEGUNDOS
    try:
        with cliente.stream(
            "GET",
            f"{url_do_seller}/catalogo",
            headers={"Accept": "application/json", "Accept-Encoding": "identity"},
            timeout=PRAZO_POR_OPERACAO,
            follow_redirects=False,
        ) as resposta:
            if resposta.status_code != httpx.codes.OK:
                raise CatalogoIndisponivelError(f"O seller respondeu {resposta.status_code} ao pedir o catálogo.")
            corpo = read_corpo_limitado(resposta, prazo, relogio)
    except (httpx.HTTPError, httpx.InvalidURL, httpx.StreamError, ValueError) as erro:
        raise CatalogoIndisponivelError(f"Não foi possível falar com o seller ({type(erro).__name__}).") from None
    try:
        return Catalogo.model_validate_json(corpo)
    except ValidationError:
        raise CatalogoIndisponivelError("O catálogo veio fora do formato esperado e foi descartado.") from None


def create_consultar_catalogo(
    url_do_seller: str,
    cliente: httpx.Client,
    relogio: Callable[[], float] = time.monotonic,
) -> AgentTool:
    @tool(name="consultar_catalogo")
    def consultar_catalogo() -> str:
        """Consulta o catálogo gratuito do seller. Traz as três informações pagas (agenda, bilheteria e mobilidade),
        com o preço em USDC, o que cada uma traz, a atualização, os tipos de atividade e as datas cobertas,
        e a lista de lugares (atrações e pontos de partida) com os ids usados nas compras. Não custa nada."""
        try:
            catalogo = fetch_catalogo(url_do_seller, cliente, relogio)
        except CatalogoIndisponivelError as erro:
            return build_erro_da_ferramenta("catalogo_indisponivel", f"Catálogo indisponível: {erro}")
        return wrap_dado_do_fornecedor("catalogo", catalogo.model_dump(by_alias=True))

    return consultar_catalogo
