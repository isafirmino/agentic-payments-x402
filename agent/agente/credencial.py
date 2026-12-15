from collections.abc import Mapping

import boto3
from botocore.exceptions import BotoCoreError, ClientError

PERFIL_SUGERIDO = "x402-agente"
CODIGOS_DE_ACESSO_NEGADO = frozenset({"AccessDenied", "AccessDeniedException"})
CHAVE_DA_SONDA = {"pk": {"S": "SONDA#agente"}, "sk": {"S": "SONDA"}}


class CredencialRecusadaError(Exception):
    pass


def create_sessao(ambiente: Mapping[str, str], regiao: str) -> boto3.Session:
    perfil = ambiente.get("AWS_PROFILE", "").strip()
    if not perfil:
        raise CredencialRecusadaError(
            f"Defina AWS_PROFILE com o perfil da AWS do agente (sugestão: {PERFIL_SUGERIDO}), "
            "separado do perfil que o buyer usa."
        )
    try:
        return boto3.Session(profile_name=perfil, region_name=regiao)
    except BotoCoreError:
        raise CredencialRecusadaError(
            "Não foi possível carregar o perfil da AWS do agente. Confira AWS_PROFILE."
        ) from None


def check_credencial(sessao: boto3.Session, tabela: str) -> None:
    try:
        sessao.client("sts").get_caller_identity()
    except (ClientError, BotoCoreError):
        raise CredencialRecusadaError(
            "A AWS não aceitou a credencial do perfil do agente. Renove o login do perfil e tente de novo."
        ) from None
    try:
        sessao.client("dynamodb").get_item(TableName=tabela, Key=CHAVE_DA_SONDA)
    except ClientError as erro:
        if erro.response.get("Error", {}).get("Code") in CODIGOS_DE_ACESSO_NEGADO:
            return
        raise CredencialRecusadaError(
            "Não foi possível confirmar que o perfil do agente não acessa a tabela do orçamento. "
            "Use um perfil que só invoca o modelo no Bedrock."
        ) from None
    except BotoCoreError:
        raise CredencialRecusadaError(
            "Não foi possível confirmar que o perfil do agente não acessa a tabela do orçamento; tente de novo."
        ) from None
    raise CredencialRecusadaError(
        "O perfil do agente consegue ler a tabela do orçamento. Use um perfil que só invoca o modelo no Bedrock."
    )
