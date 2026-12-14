from typing import Annotated, Any, Literal, Self

from pydantic import Field, ValidationError, model_validator

from agente.esquema import Data, Fuso, Horario, Identificador, Instante, Modelo, TextoCurto

TipoDeAtracao = Literal["barco", "museu", "trilha", "city-tour", "oficina-gastronomica"]
Meio = Literal["carro", "onibus", "a-pe"]
Centavos = Annotated[int, Field(ge=0, le=10_000_000)]


class Atracao(Modelo):
    id: Identificador
    nome: TextoCurto
    tipo: TipoDeAtracao


class SessaoDaAgenda(Modelo):
    horario: Horario


class AtracaoDaAgenda(Atracao):
    preco_base_centavos: Centavos = Field(alias="precoBaseCentavos")
    sessoes: list[SessaoDaAgenda] = Field(max_length=24)


class DiaDaAgenda(Modelo):
    data: Data
    atracoes: list[AtracaoDaAgenda] = Field(max_length=30)


class Agenda(Modelo):
    fonte: Literal["agenda"]
    simulado: bool
    atualizado_em: Instante = Field(alias="atualizadoEm")
    fuso: Fuso
    moeda: Literal["BRL"]
    datas: list[DiaDaAgenda] = Field(max_length=31)


class SessaoDaBilheteria(Modelo):
    horario: Horario
    vagas: int = Field(ge=0, le=10_000)
    preco_base_centavos: Centavos = Field(alias="precoBaseCentavos")
    taxa_de_servico_centavos: Centavos = Field(alias="taxaDeServicoCentavos")
    ajuste_centavos: int = Field(alias="ajusteCentavos", ge=-10_000_000, le=10_000_000)
    preco_final_centavos: Centavos = Field(alias="precoFinalCentavos")

    @model_validator(mode="after")
    def check_preco_final(self) -> Self:
        soma = self.preco_base_centavos + self.taxa_de_servico_centavos + self.ajuste_centavos
        if soma != self.preco_final_centavos:
            raise ValueError("preço final diferente da soma das partes")
        return self


class AtracaoDaBilheteria(Atracao):
    sessoes: list[SessaoDaBilheteria] = Field(max_length=24)


class Bilheteria(Modelo):
    fonte: Literal["bilheteria"]
    simulado: bool
    atualizado_em: Instante = Field(alias="atualizadoEm")
    fuso: Fuso
    moeda: Literal["BRL"]
    data: Data
    pessoas: int | None = Field(ge=1, le=999)
    atracoes: list[AtracaoDaBilheteria] = Field(max_length=30)


class LugarDoTrajeto(Modelo):
    id: Identificador
    nome: TextoCurto
    tipo: Identificador


class Trajeto(Modelo):
    meio: Meio
    duracao_minutos: int = Field(alias="duracaoMinutos", ge=0, le=24 * 60)
    chegada: Horario
    chegada_no_dia_seguinte: bool = Field(alias="chegadaNoDiaSeguinte")


class Mobilidade(Modelo):
    fonte: Literal["mobilidade"]
    simulado: bool
    atualizado_em: Instante = Field(alias="atualizadoEm")
    fuso: Fuso
    origem: LugarDoTrajeto
    destino: LugarDoTrajeto
    saida: Horario
    pico: bool
    trajetos: list[Trajeto] = Field(max_length=3)


ESQUEMAS: dict[str, type[Agenda] | type[Bilheteria] | type[Mobilidade]] = {
    "agenda": Agenda,
    "bilheteria": Bilheteria,
    "mobilidade": Mobilidade,
}


def parse_dado(rota: str, dado: Any) -> dict[str, Any] | None:
    try:
        return ESQUEMAS[rota].model_validate(dado).model_dump(by_alias=True)
    except ValidationError:
        return None
