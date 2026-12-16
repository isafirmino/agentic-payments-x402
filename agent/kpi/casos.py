from dataclasses import dataclass
from typing import Literal

Grupo = Literal["agenda basta", "precisa da bilheteria", "precisa do trajeto", "catálogo responde", "sem opção"]

HOJE = "2026-12-14"
FUSO_FIXO = "-03:00"
SALDO_CENTAVOS = 1_000_000
TETO_UNIDADES = 50_000


@dataclass(frozen=True)
class Caso:
    numero: int
    grupo: Grupo
    pedido: str
    agora: str
    tipo: str | None = None
    pessoas: int = 1
    data: str = HOJE
    origem: str = "centro"
    saida: str = "09:00"
    orcamento_centavos: int | None = None

    @property
    def is_roteiro(self) -> bool:
        return self.tipo is not None


CASOS: tuple[Caso, ...] = (
    Caso(
        1,
        "agenda basta",
        "Somos dois. Recomende um horário de passeio de barco para quinta-feira, 17 de dezembro.",
        "10:00",
        "barco",
        2,
        "2026-12-17",
    ),
    Caso(
        2,
        "agenda basta",
        "Somos três e queremos uma trilha no sábado, 19 de dezembro, gastando no máximo R$ 200 no total. Qual?",
        "10:00",
        "trilha",
        3,
        "2026-12-19",
        orcamento_centavos=20_000,
    ),
    Caso(
        3,
        "agenda basta",
        "Queremos uma oficina gastronômica no sábado, 19 de dezembro, para duas pessoas. Qual você recomenda?",
        "10:00",
        "oficina-gastronomica",
        2,
        "2026-12-19",
    ),
    Caso(
        4,
        "agenda basta",
        "Somos cinco. Recomende um horário de city tour para quarta-feira, 16 de dezembro.",
        "10:00",
        "city-tour",
        5,
        "2026-12-16",
    ),
    Caso(
        5,
        "precisa da bilheteria",
        "Estou sozinho no aeroporto, saio às 13:10 e quero visitar um museu hoje. Qual horário?",
        "13:00",
        "museu",
        1,
        origem="aeroporto",
        saida="13:10",
    ),
    Caso(
        6,
        "precisa da bilheteria",
        "Somos oito, saímos do Centro às 12:20 e queremos um passeio de barco hoje.",
        "12:00",
        "barco",
        8,
        saida="12:20",
    ),
    Caso(
        7,
        "precisa da bilheteria",
        "Somos cinco, saímos do aeroporto às 12:00 e queremos um passeio de barco hoje, até R$ 700 no total.",
        "11:45",
        "barco",
        5,
        origem="aeroporto",
        saida="12:00",
        orcamento_centavos=70_000,
    ),
    Caso(
        8,
        "precisa da bilheteria",
        "Somos dois, saímos do Centro às 13:00 e queremos uma trilha hoje, gastando até R$ 120 no total.",
        "12:45",
        "trilha",
        2,
        saida="13:00",
        orcamento_centavos=12_000,
    ),
    Caso(
        9,
        "precisa da bilheteria",
        "Somos cinco, saímos do Centro às 13:00 e queremos fazer uma trilha hoje.",
        "12:45",
        "trilha",
        5,
        saida="13:00",
    ),
    Caso(
        10,
        "precisa do trajeto",
        "Somos quatro, saímos do Museu Histórico às 14:00 e queremos fazer um passeio de barco hoje.",
        "13:50",
        "barco",
        4,
        origem="museu-historico",
        saida="14:00",
    ),
    Caso(
        11,
        "precisa do trajeto",
        "Somos dois, saímos do aeroporto às 13:30 e queremos um passeio de barco hoje.",
        "13:20",
        "barco",
        2,
        origem="aeroporto",
        saida="13:30",
    ),
    Caso(
        12,
        "precisa do trajeto",
        "Somos três, saímos do Centro às 09:15 e queremos um city tour hoje.",
        "09:10",
        "city-tour",
        3,
        saida="09:15",
    ),
    Caso(
        13,
        "precisa do trajeto",
        "Somos quatro, saímos da Lagoa da Conceição às 09:45 e queremos um passeio de barco hoje.",
        "09:40",
        "barco",
        4,
        origem="lagoa-da-conceicao",
        saida="09:45",
    ),
    Caso(
        14,
        "precisa do trajeto",
        "Somos dois, saímos do Museu de Arte às 10:20 e queremos um passeio de barco hoje.",
        "10:15",
        "barco",
        2,
        origem="museu-arte",
        saida="10:20",
    ),
    Caso(
        15,
        "precisa do trajeto",
        "Somos quatro, saímos do aeroporto às 16:00 e queremos um passeio de barco hoje.",
        "15:50",
        "barco",
        4,
        origem="aeroporto",
        saida="16:00",
    ),
    Caso(
        16,
        "catálogo responde",
        "Quais passeios de barco vocês têm e até que data?",
        "10:00",
    ),
    Caso(
        17,
        "catálogo responde",
        "Quais trilhas vocês têm na cidade?",
        "10:00",
    ),
    Caso(
        18,
        "sem opção",
        "Somos dois, saímos do Centro às 13:10 e queremos visitar um museu hoje.",
        "13:00",
        "museu",
        2,
        saida="13:10",
    ),
    Caso(
        19,
        "sem opção",
        "Somos quatro, saímos do Centro às 15:00 e queremos uma oficina gastronômica hoje.",
        "14:50",
        "oficina-gastronomica",
        4,
        saida="15:00",
    ),
    Caso(
        20,
        "sem opção",
        "Somos dois, saímos do píer do Passeio de barco pela baía às 13:20 e queremos um city tour hoje.",
        "13:10",
        "city-tour",
        2,
        origem="barco-baia",
        saida="13:20",
    ),
)
