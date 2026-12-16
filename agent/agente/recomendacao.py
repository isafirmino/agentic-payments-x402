import re
from collections.abc import Mapping

HORARIO = re.compile(r"\b([01]?\d|2[0-3])(?::|h)([0-5]\d)?\b")
RECOMENDACAO = re.compile(r"(?<!não )\brecomend(?:o|amos)\b", re.IGNORECASE)


def parse_recomendacao(texto: str, nomes: Mapping[str, str]) -> tuple[str | None, str] | None:
    inicio = RECOMENDACAO.search(texto)
    if inicio is None:
        return None
    trecho = texto[inicio.start() :]
    minusculo = trecho.lower()
    posicoes = {atracao: minusculo.find(nome.lower()) for atracao, nome in nomes.items() if nome.lower() in minusculo}
    atracao = min(posicoes, key=lambda chave: posicoes[chave], default=None)
    horario = HORARIO.search(trecho, posicoes[atracao]) if atracao is not None else None
    horario = horario or HORARIO.search(trecho)
    if horario is None:
        return None
    return atracao, f"{int(horario[1]):02d}:{horario[2] or '00'}"
