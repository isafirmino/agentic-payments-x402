import os
import subprocess
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

from agente.config import ConfigInvalidaError, load_config
from agente.conversa import create_modelo
from agente.credencial import CredencialRecusadaError, create_sessao
from kpi.agente_medido import ask_agente
from kpi.casos import CASOS, FUSO_FIXO, HOJE
from kpi.medicao import FALHA, Medida, measure_caso
from kpi.mercado import SELLER, Mercado, MercadoError
from kpi.relatorio import build_relatorio, build_resumo

RAIZ = Path(__file__).parents[2]
TSX = RAIZ / "seller" / "node_modules" / ".bin" / "tsx"
RELATORIO = RAIZ / "docs" / "kpi" / "resultado.md"
TENTATIVAS = 50


@contextmanager
def open_simulador(cliente: httpx.Client) -> Iterator[None]:
    if not TSX.exists():
        raise MercadoError("Instale antes as dependências do seller: npm ci, na pasta seller.")
    ambiente = {
        "PATH": os.environ.get("PATH", ""),
        "SIMULADOR_AGORA": f"{HOJE}T10:00:00{FUSO_FIXO}",
        "SIMULADOR_PORTA": SELLER.rsplit(":", 1)[1],
    }
    processo = subprocess.Popen([str(TSX), "src/server-simulador.ts"], cwd=RAIZ / "seller", env=ambiente)  # noqa: S603
    try:
        wait_simulador(cliente, processo)
        yield
    finally:
        processo.terminate()
        processo.wait(timeout=10)


def wait_simulador(cliente: httpx.Client, processo: subprocess.Popen[bytes]) -> None:
    for _ in range(TENTATIVAS):
        if processo.poll() is not None:
            break
        try:
            if cliente.get(f"{SELLER}/saude").json() == {"status": "simulado"}:
                return
        except (httpx.HTTPError, ValueError):
            pass
        time.sleep(0.2)
    raise MercadoError("O simulador do seller não abriu. Confira se a porta 3009 está livre.")


def main() -> int:
    try:
        config = load_config(os.environ)
        modelo = create_modelo(config, create_sessao(os.environ, config.regiao))
        medidas: list[Medida] = []
        with httpx.Client(trust_env=False) as cliente, open_simulador(cliente):
            mercado = Mercado(cliente)
            for caso in CASOS:
                medida = measure_caso(mercado, caso, lambda *pedido: ask_agente(modelo, *pedido))
                medidas.append(medida)
                sys.stdout.write(f"caso {caso.numero} de {len(CASOS)} medido\n")
                if medida.resposta.texto.startswith(FALHA):
                    sys.stdout.write(f"  {medida.resposta.texto}\n")
    except (ConfigInvalidaError, CredencialRecusadaError, MercadoError) as erro:
        sys.stderr.write(f"{erro}\n")
        return 1
    if all(medida.resposta.texto.startswith(FALHA) for medida in medidas):
        sys.stderr.write("O agente falhou em todos os casos; o relatório não foi gravado. Confira o login da AWS.\n")
        return 1
    medido_em = datetime.now(ZoneInfo("America/Sao_Paulo")).strftime("%d/%m/%Y às %H:%M")
    RELATORIO.parent.mkdir(parents=True, exist_ok=True)
    RELATORIO.write_text(build_relatorio(medidas, config.modelo, medido_em), encoding="utf-8")
    sys.stdout.write("\n".join(["", *build_resumo(medidas), "", f"Relatório: {RELATORIO}", ""]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
