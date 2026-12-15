import argparse
import asyncio
import os
import sys
from collections.abc import Callable, Sequence
from contextlib import aclosing
from dataclasses import dataclass

import httpx
from botocore.exceptions import (
    BotoCoreError,
    ClientError,
    NoCredentialsError,
    SSOError,
    TokenRetrievalError,
)
from strands import Agent
from strands.types.exceptions import MaxTokensReachedException, ModelThrottledException

from agente.buyer import ClienteDoBuyer, ResumoDaTarefa
from agente.config import NOME_DA_TABELA, ConfigInvalidaError, load_config
from agente.conversa import Conversa, create_agente, create_ferramentas, create_modelo, stream_turno
from agente.credencial import CODIGOS_DE_ACESSO_NEGADO, CredencialRecusadaError, check_credencial, create_sessao
from agente.ferramentas import UUID
from agente.resumo import format_resumo, read_resumo

CODIGO_DE_ERRO = 1
CODIGO_DE_USO_INVALIDO = 2
CODIGO_DE_INTERRUPCAO = 130
COMANDO_DE_SAIDA = "sair"
CODIGOS_DE_CREDENCIAL_VENCIDA = frozenset(
    {"ExpiredToken", "ExpiredTokenException", "InvalidClientTokenId", "UnrecognizedClientException"}
)
MENSAGEM_DE_LOGIN = "O perfil do agente está sem credencial válida da AWS. Renove o login do perfil e tente de novo."


def write_saida(texto: str) -> None:
    sys.stdout.write(texto)
    sys.stdout.flush()


def write_erro(texto: str) -> None:
    sys.stderr.write(texto)
    sys.stderr.flush()


@dataclass(frozen=True)
class Terminal:
    ler: Callable[[str], str] = input
    escrever: Callable[[str], None] = write_saida
    escrever_erro: Callable[[str], None] = write_erro


MENSAGENS_POR_ERRO: tuple[tuple[tuple[type[Exception], ...], str], ...] = (
    ((NoCredentialsError, SSOError, TokenRetrievalError), MENSAGEM_DE_LOGIN),
    ((ModelThrottledException,), "O Bedrock limitou as chamadas ao modelo. Espere um pouco e tente de novo."),
    (
        (MaxTokensReachedException,),
        "A resposta passou do tamanho máximo do modelo. Faça uma pergunta mais específica.",
    ),
    ((BotoCoreError,), "Não foi possível falar com o modelo no Bedrock. Confira a conexão e tente de novo."),
)


def describe_recusa_da_aws(erro: ClientError) -> str:
    codigo = erro.response.get("Error", {}).get("Code")
    if codigo in CODIGOS_DE_CREDENCIAL_VENCIDA:
        return MENSAGEM_DE_LOGIN
    if codigo in CODIGOS_DE_ACESSO_NEGADO:
        return "O perfil do agente não tem permissão para usar o modelo no Bedrock."
    return "O modelo no Bedrock recusou o pedido agora. Tente de novo em instantes."


def describe_erro_do_modelo(erro: BaseException) -> str:
    origem = erro
    while True:
        if isinstance(origem, ClientError):
            return describe_recusa_da_aws(origem)
        for tipos, mensagem in MENSAGENS_POR_ERRO:
            if isinstance(origem, tipos):
                return mensagem
        if origem.__cause__ is None:
            return f"Erro inesperado na resposta ({type(origem).__name__}). O turno foi descartado."
        origem = origem.__cause__


async def write_turno(agente: Agent, conversa: Conversa, texto: str, escrever: Callable[[str], None]) -> None:
    async with aclosing(stream_turno(agente, conversa, texto)) as trechos:
        async for trecho in trechos:
            if isinstance(trecho, str):
                escrever(trecho)


def run_turno(agente: Agent, conversa: Conversa, texto: str, terminal: Terminal) -> None:
    try:
        asyncio.run(write_turno(agente, conversa, texto, terminal.escrever))
    except KeyboardInterrupt:
        terminal.escrever("\nResposta interrompida.\n")
        return
    except Exception as erro:
        terminal.escrever(f"\n{describe_erro_do_modelo(erro)}\n")
        return
    terminal.escrever("\n")


def show_resumo(cliente: ClienteDoBuyer, conversa: Conversa, terminal: Terminal) -> None:
    try:
        terminal.escrever(f"\n{format_resumo(read_resumo(cliente, conversa.tarefa_id))}\n\n")
    except KeyboardInterrupt:
        terminal.escrever("\nLeitura do resumo interrompida; o gasto não foi lido.\n\n")


def run_chat(agente: Agent, conversa: Conversa, cliente: ClienteDoBuyer, terminal: Terminal) -> int:
    while True:
        try:
            texto = terminal.ler("> ").strip()
        except EOFError:
            terminal.escrever("\n")
            show_resumo(cliente, conversa, terminal)
            return 0
        except KeyboardInterrupt:
            terminal.escrever("\n")
            show_resumo(cliente, conversa, terminal)
            return CODIGO_DE_INTERRUPCAO
        if not texto:
            continue
        if texto.lower() == COMANDO_DE_SAIDA:
            show_resumo(cliente, conversa, terminal)
            return 0
        run_turno(agente, conversa, texto, terminal)
        show_resumo(cliente, conversa, terminal)


def create_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="conversar", description="Conversa com o agente buyer no terminal.")
    parser.add_argument("--tarefa", required=True, help="Id da tarefa criada pela operadora (UUID).")
    return parser


def create_cliente_http() -> httpx.Client:
    return httpx.Client()


def main(argumentos: Sequence[str] | None = None, terminal: Terminal | None = None) -> int:
    terminal = terminal or Terminal()
    tarefa_id: str = create_parser().parse_args(argumentos).tarefa.strip()
    if not UUID.match(tarefa_id):
        terminal.escrever_erro("O id da tarefa precisa ser um UUID v4 em minúsculas, como o criado pelo buyer.\n")
        return CODIGO_DE_USO_INVALIDO
    try:
        config = load_config(os.environ)
        sessao = create_sessao(os.environ, config.regiao)
        check_credencial(sessao, NOME_DA_TABELA)
    except (ConfigInvalidaError, CredencialRecusadaError) as erro:
        terminal.escrever_erro(f"{erro}\n")
        return CODIGO_DE_ERRO
    except KeyboardInterrupt:
        return CODIGO_DE_INTERRUPCAO
    conversa = Conversa(tarefa_id)
    with create_cliente_http() as cliente_http:
        cliente = ClienteDoBuyer(config.url_do_buyer, cliente_http)
        try:
            resumo = read_resumo(cliente, tarefa_id)
        except KeyboardInterrupt:
            return CODIGO_DE_INTERRUPCAO
        if not isinstance(resumo, ResumoDaTarefa):
            motivo = "o buyer não respondeu" if resumo is None else resumo.erro.mensagem
            terminal.escrever_erro(f"Não foi possível abrir a tarefa: {motivo}\n")
            return CODIGO_DE_ERRO
        agente = create_agente(create_modelo(config, sessao), create_ferramentas(config, cliente_http))
        terminal.escrever(f"Conversa da tarefa {tarefa_id}. Escreva '{COMANDO_DE_SAIDA}' para encerrar.\n")
        return run_chat(agente, conversa, cliente, terminal)
