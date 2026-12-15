import asyncio
import json
from contextlib import aclosing
from datetime import UTC, datetime

import pytest
from strands import Agent

from agente.conversa import (
    TEMPERATURA,
    Conversa,
    build_estado_do_turno,
    create_agente,
    create_ferramentas,
    create_modelo,
    stream_turno,
)
from agente.etapas import Etapa
from agente.ferramentas import CHAVE_DA_TAREFA, CHAVE_DO_CACHE
from agente.passeio import CHAVE_DO_PASSEIO
from agente.prompt import build_prompt
from tests.apoio import ModeloRoteiro
from tests.falsos import CONFIG, TAREFA, ModeloComFalha, ServicosFalsos, create_espia, create_sessao_isolada

COMPRA = {"ferramenta": "comprar_bilheteria", "argumentos": {"tipo": "barco", "pessoas": 4}}
ESPIA = {"ferramenta": "espiar_estado", "argumentos": {}}


def collect_turno(agente: Agent, conversa: Conversa, texto: str) -> list[str]:
    async def run() -> list[str]:
        return [trecho async for trecho in stream_turno(agente, conversa, texto) if isinstance(trecho, str)]

    return asyncio.run(run())


def test_estado_do_turno_e_um_dicionario_novo_com_a_tarefa_e_a_memoria() -> None:
    conversa = Conversa(TAREFA)
    primeiro = build_estado_do_turno(conversa)
    segundo = build_estado_do_turno(conversa)
    assert primeiro == {CHAVE_DA_TAREFA: TAREFA, CHAVE_DO_CACHE: conversa.compras, CHAVE_DO_PASSEIO: conversa.passeio}
    assert primeiro is not segundo
    assert primeiro[CHAVE_DO_CACHE] is segundo[CHAVE_DO_CACHE]


def test_cada_conversa_tem_a_propria_memoria() -> None:
    assert Conversa(TAREFA).compras is not Conversa(TAREFA).compras


def test_dois_turnos_reusam_a_memoria_sem_pagar_de_novo_e_com_estado_novo() -> None:
    servicos = ServicosFalsos()
    estados: list[dict[str, object]] = []
    ferramentas = [*create_ferramentas(CONFIG, servicos.create_cliente()), create_espia(estados)]
    modelo = ModeloRoteiro(
        [COMPRA, ESPIA, {"texto": "Há vagas às 14h30."}, COMPRA, ESPIA, {"texto": "Continua às 14h30."}]
    )
    agente = create_agente(modelo, ferramentas)
    conversa = Conversa(TAREFA)

    assert collect_turno(agente, conversa, "Somos 4, barco hoje?") == ["Há vagas às 14h30."]
    assert collect_turno(agente, conversa, "E de novo?") == ["Continua às 14h30."]

    assert len(servicos.compras) == 1
    assert str(servicos.compras[0].url).endswith(f"/tarefas/{TAREFA}/compras")
    segundo_resultado = json.loads(modelo.chamadas[4][-1]["content"][0]["toolResult"]["content"][0]["text"])
    assert "repetida" in segundo_resultado
    assert estados[0] is not estados[1]
    assert estados[0]["request_state"] is not estados[1]["request_state"]
    assert estados[0][CHAVE_DO_CACHE] is conversa.compras
    assert estados[1][CHAVE_DO_CACHE] is conversa.compras
    assert estados[1][CHAVE_DA_TAREFA] == TAREFA


def test_as_ferramentas_sao_o_catalogo_as_tres_compras_e_o_cartao() -> None:
    nomes = [ferramenta.tool_name for ferramenta in create_ferramentas(CONFIG, ServicosFalsos().create_cliente())]
    assert nomes == ["consultar_catalogo", "comprar_agenda", "comprar_bilheteria", "comprar_trajeto", "indicar_passeio"]


def test_cria_o_modelo_do_bedrock_com_a_sessao_e_a_temperatura(monkeypatch: pytest.MonkeyPatch) -> None:
    sessao = create_sessao_isolada(monkeypatch)
    modelo = create_modelo(CONFIG, sessao)
    assert modelo.config["model_id"] == "modelo-falso"
    assert modelo.config.get("temperature") == TEMPERATURA
    assert modelo.client.meta.region_name == "us-east-1"


def test_remonta_o_prompt_a_cada_turno_com_a_hora_atual() -> None:
    agente = create_agente(ModeloRoteiro([{"texto": "Oi."}]), [])
    instante = datetime(2026, 12, 15, 0, 30, tzinfo=UTC)

    async def consumir() -> list[str | Etapa]:
        return [trecho async for trecho in stream_turno(agente, Conversa(TAREFA), "Oi", lambda: instante)]

    asyncio.run(consumir())
    assert agente.system_prompt == build_prompt(instante)


def test_turno_que_falha_restaura_o_historico_mesmo_com_a_janela_do_strands_cheia() -> None:
    servicos = ServicosFalsos()
    agente = create_agente(
        ModeloComFalha([COMPRA, {"erro": RuntimeError("falhou")}]),
        create_ferramentas(CONFIG, servicos.create_cliente()),
    )
    for numero in range(20):
        agente.messages.append({"role": "user", "content": [{"text": f"pergunta {numero}"}]})
        agente.messages.append({"role": "assistant", "content": [{"text": f"resposta {numero}"}]})
    antes = list(agente.messages)
    conversa = Conversa(TAREFA)
    with pytest.raises(Exception, match="falhou"):
        collect_turno(agente, conversa, "Barco hoje?")
    assert agente.messages == antes
    assert len(servicos.compras) == 1
    assert len(conversa.compras.resultados) == 1


def test_quem_para_de_ler_no_meio_nao_deixa_o_turno_no_historico() -> None:
    agente = create_agente(ModeloRoteiro([{"texto": "Oi."}]), [])

    async def parar() -> None:
        async with aclosing(stream_turno(agente, Conversa(TAREFA), "Oi")) as trechos:
            async for _trecho in trechos:
                break

    asyncio.run(parar())
    assert agente.messages == []
