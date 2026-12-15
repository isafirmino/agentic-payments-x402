from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import urlsplit

REGIAO = "us-east-1"
MODELO_PADRAO = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
URL_DO_SELLER_PADRAO = "http://127.0.0.1:3000"
URL_DO_BUYER_PADRAO = "http://127.0.0.1:3001"
NOME_DA_TABELA = "AgenticPayments-Orcamento"
HOSTS_LOCAIS = frozenset({"127.0.0.1", "localhost", "::1"})


class ConfigInvalidaError(ValueError):
    pass


@dataclass(frozen=True)
class Config:
    regiao: str
    modelo: str
    url_do_seller: str
    url_do_buyer: str


def parse_url_de_servico(nome: str, valor: str) -> str:
    erro_de_formato = ConfigInvalidaError(f"{nome} precisa ser uma URL http ou https com host e porta válidos.")
    try:
        partes = urlsplit(valor.strip())
        _ = partes.port
    except ValueError:
        raise erro_de_formato from None
    if partes.scheme not in {"http", "https"} or not partes.hostname:
        raise erro_de_formato
    if any(caractere.isspace() or caractere == "\\" for caractere in partes.netloc):
        raise erro_de_formato
    if partes.scheme == "http" and partes.hostname not in HOSTS_LOCAIS:
        raise ConfigInvalidaError(f"{nome} só aceita http em 127.0.0.1, localhost ou ::1; fora disso, use https.")
    if partes.username is not None or partes.password is not None:
        raise ConfigInvalidaError(f"{nome} não pode ter usuário nem senha.")
    if partes.path not in {"", "/"}:
        raise ConfigInvalidaError(f"{nome} precisa ser só a origem, sem caminho.")
    if partes.query or partes.fragment:
        raise ConfigInvalidaError(f"{nome} não pode ter query nem fragmento.")
    return f"{partes.scheme}://{partes.netloc}"


def load_config(ambiente: Mapping[str, str]) -> Config:
    modelo = ambiente.get("MODEL_ID", MODELO_PADRAO).strip()
    if not modelo:
        raise ConfigInvalidaError("MODEL_ID não pode ser vazio.")
    return Config(
        regiao=REGIAO,
        modelo=modelo,
        url_do_seller=parse_url_de_servico("SELLER_URL", ambiente.get("SELLER_URL", URL_DO_SELLER_PADRAO)),
        url_do_buyer=parse_url_de_servico("BUYER_URL", ambiente.get("BUYER_URL", URL_DO_BUYER_PADRAO)),
    )
