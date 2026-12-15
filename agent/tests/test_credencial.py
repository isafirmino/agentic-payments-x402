from pathlib import Path
from typing import Any

import pytest
from botocore.exceptions import EndpointConnectionError, NoCredentialsError
from botocore.stub import Stubber

from agente.config import NOME_DA_TABELA
from agente.credencial import CredencialRecusadaError, check_credencial, create_sessao
from tests.falsos import CONTA_FICTICIA, create_sessao_isolada

SONDA = {"TableName": NOME_DA_TABELA, "Key": {"pk": {"S": "SONDA#agente"}, "sk": {"S": "SONDA"}}}
ARN = f"arn:aws:iam::{CONTA_FICTICIA}:user/agente"
IDENTIDADE = {"UserId": "AIDAFALSO", "Account": CONTA_FICTICIA, "Arn": ARN}


class Clientes:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.sessao = create_sessao_isolada(monkeypatch)
        self.sts = self.sessao.client("sts")
        self.dynamodb = self.sessao.client("dynamodb")
        self.stub_sts = Stubber(self.sts)
        self.stub_dynamodb = Stubber(self.dynamodb)
        self.stub_sts.activate()
        self.stub_dynamodb.activate()
        self.pedidos: list[str] = []
        clientes = {"sts": self.sts, "dynamodb": self.dynamodb}

        def create_cliente(nome: str, **_opcoes: Any) -> Any:
            self.pedidos.append(nome)
            return clientes[nome]

        monkeypatch.setattr(self.sessao, "client", create_cliente)

    def accept_identidade(self) -> None:
        self.stub_sts.add_response("get_caller_identity", IDENTIDADE, {})

    def check(self) -> None:
        check_credencial(self.sessao, NOME_DA_TABELA)

    def assert_sem_pendencias(self) -> None:
        self.stub_sts.assert_no_pending_responses()
        self.stub_dynamodb.assert_no_pending_responses()


@pytest.fixture
def clientes(monkeypatch: pytest.MonkeyPatch) -> Clientes:
    return Clientes(monkeypatch)


def assert_recusa(clientes: Clientes, trecho: str) -> None:
    with pytest.raises(CredencialRecusadaError) as erro:
        clientes.check()
    mensagem = str(erro.value)
    assert trecho in mensagem
    assert CONTA_FICTICIA not in mensagem
    assert "arn:" not in mensagem
    assert erro.value.__cause__ is None
    assert erro.value.__suppress_context__ or erro.value.__context__ is None


def test_aceita_o_perfil_que_nao_le_a_tabela(clientes: Clientes) -> None:
    clientes.accept_identidade()
    clientes.stub_dynamodb.add_client_error(
        "get_item",
        service_error_code="AccessDeniedException",
        service_message=f"User: {ARN} is not authorized to perform: dynamodb:GetItem",
        http_status_code=400,
        expected_params=SONDA,
    )
    clientes.check()
    clientes.assert_sem_pendencias()


@pytest.mark.parametrize("ambiente", [{}, {"AWS_PROFILE": "  "}])
def test_exige_aws_profile(ambiente: dict[str, str]) -> None:
    with pytest.raises(CredencialRecusadaError, match="AWS_PROFILE"):
        create_sessao(ambiente, "us-east-1")


def test_recusa_perfil_inexistente(monkeypatch: pytest.MonkeyPatch) -> None:
    create_sessao_isolada(monkeypatch)
    with pytest.raises(CredencialRecusadaError, match="Confira AWS_PROFILE"):
        create_sessao({"AWS_PROFILE": "nao-existe"}, "us-east-1")


def test_usa_o_perfil_mesmo_com_chaves_no_ambiente(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    create_sessao_isolada(monkeypatch)
    arquivo = tmp_path / "credentials"
    arquivo.write_text("[x402-agente]\naws_access_key_id = do-perfil\naws_secret_access_key = ficticio\n")
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(arquivo))
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "do-ambiente")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "ficticio")
    credencial = create_sessao({"AWS_PROFILE": "x402-agente"}, "us-east-1").get_credentials()
    assert credencial is not None
    assert credencial.access_key == "do-perfil"


def test_recusa_credencial_que_a_aws_nao_aceita(clientes: Clientes) -> None:
    clientes.stub_sts.add_client_error(
        "get_caller_identity", service_error_code="ExpiredToken", service_message="expirado", http_status_code=403
    )
    assert_recusa(clientes, "não aceitou a credencial")
    assert clientes.pedidos == ["sts"]


def test_recusa_perfil_sem_credencial(clientes: Clientes, monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(**_opcoes: Any) -> Any:
        raise NoCredentialsError

    monkeypatch.setattr(clientes.sts, "get_caller_identity", fail)
    assert_recusa(clientes, "não aceitou a credencial")


def test_recusa_perfil_que_le_a_tabela(clientes: Clientes) -> None:
    clientes.accept_identidade()
    clientes.stub_dynamodb.add_response(
        "get_item",
        {},
        SONDA,
    )
    assert_recusa(clientes, "consegue ler a tabela do orçamento")


@pytest.mark.parametrize("codigo", ["ResourceNotFoundException", "ValidationException"])
def test_recusa_quando_a_tabela_nao_nega_o_acesso(clientes: Clientes, codigo: str) -> None:
    clientes.accept_identidade()
    clientes.stub_dynamodb.add_client_error(
        "get_item", service_error_code=codigo, service_message=ARN, http_status_code=400
    )
    assert_recusa(clientes, "Não foi possível confirmar")


def test_recusa_quando_a_conferencia_da_tabela_falha(clientes: Clientes, monkeypatch: pytest.MonkeyPatch) -> None:
    clientes.accept_identidade()

    def fail(**_opcoes: Any) -> Any:
        raise EndpointConnectionError(endpoint_url="https://dynamodb.us-east-1.amazonaws.com")

    monkeypatch.setattr(clientes.dynamodb, "get_item", fail)
    assert_recusa(clientes, "Não foi possível confirmar")
