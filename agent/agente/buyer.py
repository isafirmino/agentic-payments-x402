import hashlib
import json
import logging
import threading
import time
from collections.abc import Callable
from typing import Annotated, Any, Literal

import boto3
import httpx
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.exceptions import BotoCoreError, ClientError
from pydantic import Field, StringConstraints, ValidationError

from agente.config import REGIAO
from agente.esquema import Instante, Modelo, TextoLongo

logger = logging.getLogger(__name__)

PRAZO_TOTAL_SEGUNDOS = 90.0
PRAZO_POR_OPERACAO = httpx.Timeout(connect=5.0, read=80.0, write=5.0, pool=5.0)
TAMANHO_MAXIMO_BYTES = 128 * 1024

Rota = Literal["agenda", "bilheteria", "mobilidade"]
Unidades = Annotated[str, StringConstraints(pattern=r"^[0-9]{1,9}$")]
IdDaReserva = Annotated[
    str, StringConstraints(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
]
Hash = Annotated[str, StringConstraints(pattern=r"^0x[0-9a-f]{64}$")]
EstadoDaCompra = Literal["pendente", "incerta", "confirmada", "liberada", "desconhecido"]
TipoDeErro = Literal[
    "pedido_invalido", "orcamento", "consulta_recusada", "oferta_recusada", "fornecedor", "indisponivel"
]
Motivo = Annotated[str, StringConstraints(pattern=r"^[a-z_]{1,40}$")]


class Compra(Modelo):
    reserva_id: IdDaReserva = Field(alias="reservaId")
    estado: EstadoDaCompra
    valor: Unidades
    hash: Hash | None = None


class CompraConcluida(Compra):
    saldo_disponivel: Unidades | None = Field(default=None, alias="saldoDisponivel")
    dado: dict[str, Any]


class ErroDoBuyer(Modelo):
    tipo: TipoDeErro
    motivo: Motivo
    mensagem: TextoLongo
    mensagem_do_seller: TextoLongo | None = Field(default=None, alias="mensagemDoSeller")


class Recusa(Modelo):
    erro: ErroDoBuyer
    saldo_disponivel: Unidades | None = Field(default=None, alias="saldoDisponivel")
    compra: Compra | None = None


class CompraDaTarefa(Modelo):
    reserva_id: IdDaReserva = Field(alias="reservaId")
    rota: Rota
    valor: Unidades
    estado: EstadoDaCompra
    criada_em: Instante = Field(alias="criadaEm")
    hash: Hash | None = None


class ResumoDaTarefa(Modelo):
    tarefa_id: IdDaReserva = Field(alias="tarefaId")
    teto: Unidades
    disponivel: Unidades
    reservado: Unidades
    gasto_confirmado: Unidades = Field(alias="gastoConfirmado")
    compras: list[CompraDaTarefa] = Field(max_length=200)
    avisos: list[TextoLongo] = Field(max_length=20)


class BuyerIndisponivelError(Exception):
    pass


class BuyerNaoAlcancadoError(BuyerIndisponivelError):
    pass


class CompraIncertaError(BuyerIndisponivelError):
    pass


AssinadorDePedido = Callable[[str, str, dict[str, str], bytes | None], dict[str, str]]


def create_assinador_sigv4(
    regiao: str = REGIAO,
    sessao: boto3.Session | None = None,
) -> AssinadorDePedido:
    sessao_aws = sessao or boto3.Session(region_name=regiao)
    trava = threading.Lock()

    def sign_pedido(metodo: str, url: str, cabecalhos: dict[str, str], conteudo: bytes | None) -> dict[str, str]:
        try:
            with trava:
                credenciais = sessao_aws.get_credentials()
            if credenciais is None:
                raise BuyerNaoAlcancadoError("Credenciais AWS indisponíveis para chamar o buyer.")
            congeladas = credenciais.get_frozen_credentials()
        except (BotoCoreError, ClientError) as erro:
            logger.warning("credenciais AWS indisponíveis para assinar chamada ao buyer: %s", type(erro).__name__)
            raise BuyerNaoAlcancadoError("Credenciais AWS indisponíveis para chamar o buyer.") from None
        dados = conteudo or b""
        com_hash = {**cabecalhos, "x-amz-content-sha256": hashlib.sha256(dados).hexdigest()}
        requisicao = AWSRequest(method=metodo, url=url, data=dados, headers=com_hash)
        SigV4Auth(congeladas, "lambda", regiao).add_auth(requisicao)
        return dict(requisicao.headers.items())

    return sign_pedido


class ClienteDoBuyer:
    def __init__(
        self,
        url_do_buyer: str,
        cliente: httpx.Client,
        relogio: Callable[[], float] = time.monotonic,
        assinar: AssinadorDePedido | None = None,
    ) -> None:
        self.url_do_buyer = url_do_buyer
        self.cliente = cliente
        self.relogio = relogio
        self.assinar = assinar or (create_assinador_sigv4() if url_do_buyer.startswith("https://") else None)

    def send_pedido(self, metodo: str, caminho: str, corpo: dict[str, Any] | None = None) -> tuple[int, bytes]:
        prazo = self.relogio() + PRAZO_TOTAL_SEGUNDOS
        url = f"{self.url_do_buyer}{caminho}"
        cabecalhos = {"Accept": "application/json", "Accept-Encoding": "identity"}
        conteudo = None
        if corpo is not None:
            cabecalhos["Content-Type"] = "application/json"
            conteudo = json.dumps(corpo).encode()
        if self.assinar is not None:
            cabecalhos = self.assinar(metodo, url, cabecalhos, conteudo)
        try:
            with self.cliente.stream(
                metodo,
                url,
                headers=cabecalhos,
                content=conteudo,
                timeout=PRAZO_POR_OPERACAO,
                follow_redirects=False,
            ) as resposta:
                if resposta.headers.get("content-encoding", "identity").lower() != "identity":
                    raise BuyerIndisponivelError("O buyer respondeu fora do contrato.")
                partes: list[bytes] = []
                tamanho = 0
                for parte in resposta.iter_raw():
                    tamanho += len(parte)
                    if tamanho > TAMANHO_MAXIMO_BYTES:
                        raise BuyerIndisponivelError("A resposta do buyer passou do tamanho máximo aceito.")
                    if self.relogio() > prazo:
                        raise BuyerIndisponivelError("O buyer demorou demais para responder.")
                    partes.append(parte)
                return resposta.status_code, b"".join(partes)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout, httpx.InvalidURL) as erro:
            logger.warning("buyer não alcançado: %s", type(erro).__name__)
            raise BuyerNaoAlcancadoError("Não foi possível falar com o buyer.") from None
        except (httpx.HTTPError, httpx.StreamError) as erro:
            logger.warning("falha na conversa com o buyer: %s", type(erro).__name__)
            raise BuyerIndisponivelError("O buyer não respondeu como esperado.") from None

    def buy_informacao(self, tarefa_id: str, rota: Rota, consulta: dict[str, str | int]) -> CompraConcluida | Recusa:
        try:
            status, corpo = self.send_pedido(
                "POST", f"/tarefas/{tarefa_id}/compras", {"rota": rota, "consulta": consulta}
            )
        except BuyerNaoAlcancadoError:
            raise
        except BuyerIndisponivelError as erro:
            raise CompraIncertaError(str(erro)) from None
        try:
            if status == httpx.codes.OK:
                return CompraConcluida.model_validate_json(corpo)
            return Recusa.model_validate_json(corpo)
        except ValidationError:
            logger.warning("resposta da compra fora do contrato: status %s", status)
            raise CompraIncertaError("O buyer respondeu fora do contrato.") from None

    def get_resumo(self, tarefa_id: str) -> ResumoDaTarefa | Recusa:
        status, corpo = self.send_pedido("GET", f"/tarefas/{tarefa_id}")
        try:
            if status == httpx.codes.OK:
                return ResumoDaTarefa.model_validate_json(corpo)
            return Recusa.model_validate_json(corpo)
        except ValidationError:
            logger.warning("resumo fora do contrato: status %s", status)
            raise BuyerIndisponivelError("O buyer respondeu fora do contrato.") from None
