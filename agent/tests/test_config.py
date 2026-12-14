import pytest

from agente.config import (
    MODELO_PADRAO,
    REGIAO,
    URL_DO_BUYER_PADRAO,
    URL_DO_SELLER_PADRAO,
    Config,
    ConfigInvalidaError,
    load_config,
)


def test_usa_os_padroes_locais_sem_variaveis() -> None:
    assert load_config({}) == Config(
        regiao=REGIAO,
        modelo=MODELO_PADRAO,
        url_do_seller=URL_DO_SELLER_PADRAO,
        url_do_buyer=URL_DO_BUYER_PADRAO,
    )


def test_aceita_https_em_qualquer_host_e_remove_a_barra_final() -> None:
    config = load_config(
        {
            "MODEL_ID": " outro-modelo ",
            "SELLER_URL": " https://seller.exemplo.com/ ",
            "BUYER_URL": "http://localhost:4000/",
        }
    )
    assert config == Config(
        regiao=REGIAO,
        modelo="outro-modelo",
        url_do_seller="https://seller.exemplo.com",
        url_do_buyer="http://localhost:4000",
    )


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "[::1]"])
def test_aceita_http_nos_hosts_locais(host: str) -> None:
    assert load_config({"BUYER_URL": f"http://{host}:3001"}).url_do_buyer == f"http://{host}:3001"


@pytest.mark.parametrize(
    ("variavel", "valor", "mensagem"),
    [
        ("BUYER_URL", "http://10.0.0.5:3001", "só aceita http em 127.0.0.1"),
        ("BUYER_URL", "ftp://127.0.0.1", "URL http ou https"),
        ("SELLER_URL", "http://[::1", "URL http ou https"),
        ("SELLER_URL", "https://seller:abc", "porta válidos"),
        ("BUYER_URL", "http://127.0.0.1:99999", "porta válidos"),
        ("BUYER_URL", "http://127.0.0.1:3000\\evil.com", "porta válidos"),
        ("SELLER_URL", "https://seller exemplo.com", "porta válidos"),
        ("SELLER_URL", "https://", "URL http ou https"),
        ("SELLER_URL", "texto solto", "URL http ou https"),
        ("SELLER_URL", "https://usuario:senha@seller.exemplo.com", "usuário nem senha"),
        ("BUYER_URL", "https://usuario@buyer.exemplo.com", "usuário nem senha"),
        ("BUYER_URL", "https://buyer.exemplo.com/?x=1", "query nem fragmento"),
        ("SELLER_URL", "https://seller.exemplo.com/#topo", "query nem fragmento"),
        ("SELLER_URL", "https://seller.exemplo.com/api", "sem caminho"),
    ],
)
def test_recusa_urls_inseguras_ou_invalidas(variavel: str, valor: str, mensagem: str) -> None:
    with pytest.raises(ConfigInvalidaError, match=mensagem) as erro:
        load_config({variavel: valor})
    assert variavel in str(erro.value)


def test_recusa_modelo_vazio() -> None:
    with pytest.raises(ConfigInvalidaError, match="MODEL_ID"):
        load_config({"MODEL_ID": "  "})
