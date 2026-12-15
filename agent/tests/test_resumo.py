import copy

from agente.buyer import ClienteDoBuyer, Recusa, ResumoDaTarefa
from agente.resumo import RESUMO_INDISPONIVEL, format_resumo, read_resumo
from tests.falsos import BUYER, EXEMPLOS, TAREFA, ServicosFalsos

RESUMO = EXEMPLOS["resumo_da_tarefa"]["corpo"]
COMPRA = RESUMO["compras"][0]


def test_mostra_o_resumo_do_contrato() -> None:
    assert format_resumo(ResumoDaTarefa.model_validate(RESUMO)) == "\n".join(
        [
            "Compras desta tarefa:",
            "- bilheteria: 0.03 USDC (confirmada)",
            "Gasto confirmado: 0.03 USDC",
            "Aguardando confirmação: 0 USDC",
            "Disponível: 0.02 USDC",
        ]
    )


def test_separa_o_gasto_confirmado_do_que_aguarda_confirmacao_e_mostra_os_avisos() -> None:
    corpo = copy.deepcopy(RESUMO)
    corpo["compras"] = [
        COMPRA,
        {**COMPRA, "rota": "agenda", "valor": "10000", "estado": "pendente", "hash": None},
        {**COMPRA, "rota": "mobilidade", "valor": "20000", "estado": "incerta", "hash": None},
        {**COMPRA, "rota": "agenda", "valor": "10000", "estado": "liberada", "hash": None},
        {**COMPRA, "rota": "agenda", "valor": "10000", "estado": "desconhecido", "hash": None},
    ]
    corpo.update(teto="100000", disponivel="30000", reservado="40000", gastoConfirmado="30000")
    corpo["avisos"] = ["Uma compra incerta ainda não foi conferida na blockchain."]
    texto = format_resumo(ResumoDaTarefa.model_validate(corpo))
    assert "- agenda: 0.01 USDC (aguardando confirmação)" in texto
    assert "- mobilidade: 0.02 USDC (aguardando conferência na blockchain)" in texto
    assert "- agenda: 0.01 USDC (liberada, sem gasto)" in texto
    assert "- agenda: 0.01 USDC (estado desconhecido)" in texto
    assert "Gasto confirmado: 0.03 USDC" in texto
    assert "Aguardando confirmação: 0.04 USDC" in texto
    assert "Disponível: 0.03 USDC" in texto
    assert texto.endswith("Aviso: Uma compra incerta ainda não foi conferida na blockchain.")


def test_tarefa_sem_compras() -> None:
    corpo = {**RESUMO, "compras": [], "disponivel": "50000", "gastoConfirmado": "0"}
    texto = format_resumo(ResumoDaTarefa.model_validate(corpo))
    assert "- nenhuma compra" in texto
    assert "Gasto confirmado: 0 USDC" in texto


def test_sem_resumo_nao_inventa_numero() -> None:
    texto = format_resumo(None)
    assert texto == RESUMO_INDISPONIVEL
    assert "o gasto não pôde ser lido" in texto
    assert not any(caractere.isdigit() for caractere in texto)


def test_recusa_do_buyer_mostra_a_mensagem_dele() -> None:
    recusa = Recusa.model_validate(EXEMPLOS["tarefa_inexistente"]["corpo"])
    assert format_resumo(recusa) == "Resumo indisponível agora: Tarefa inexistente."


def test_le_o_resumo_pelo_buyer() -> None:
    servicos = ServicosFalsos()
    resultado = read_resumo(ClienteDoBuyer(BUYER, servicos.create_cliente()), TAREFA)
    assert isinstance(resultado, ResumoDaTarefa)
    assert str(servicos.resumos[0].url) == f"{BUYER}/tarefas/{TAREFA}"


def test_get_que_falha_vira_resumo_indisponivel() -> None:
    servicos = ServicosFalsos()
    servicos.resumo_falha = True
    assert read_resumo(ClienteDoBuyer(BUYER, servicos.create_cliente()), TAREFA) is None
