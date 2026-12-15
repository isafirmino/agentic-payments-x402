from agente.buyer import BuyerIndisponivelError, ClienteDoBuyer, Recusa, ResumoDaTarefa
from agente.ferramentas import format_usdc

RESUMO_INDISPONIVEL = "Resumo indisponível agora; o gasto não pôde ser lido."
DESCRICAO_DO_ESTADO = {
    "confirmada": "confirmada",
    "pendente": "aguardando confirmação",
    "incerta": "aguardando conferência na blockchain",
    "liberada": "liberada, sem gasto",
    "desconhecido": "estado desconhecido",
}


def read_resumo(cliente: ClienteDoBuyer, tarefa_id: str) -> ResumoDaTarefa | Recusa | None:
    try:
        return cliente.get_resumo(tarefa_id)
    except BuyerIndisponivelError:
        return None


def format_resumo(resultado: ResumoDaTarefa | Recusa | None) -> str:
    if resultado is None:
        return RESUMO_INDISPONIVEL
    if isinstance(resultado, Recusa):
        return f"Resumo indisponível agora: {resultado.erro.mensagem}"
    linhas = ["Compras desta tarefa:"]
    if not resultado.compras:
        linhas.append("- nenhuma compra")
    linhas.extend(
        f"- {compra.rota}: {format_usdc(compra.valor)} USDC ({DESCRICAO_DO_ESTADO[compra.estado]})"
        for compra in resultado.compras
    )
    linhas.append(f"Gasto confirmado: {format_usdc(resultado.gasto_confirmado)} USDC")
    linhas.append(f"Aguardando confirmação: {format_usdc(resultado.reservado)} USDC")
    linhas.append(f"Disponível: {format_usdc(resultado.disponivel)} USDC")
    linhas.extend(f"Aviso: {aviso}" for aviso in resultado.avisos)
    return "\n".join(linhas)
