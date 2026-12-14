import unicodedata
from datetime import date
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints

CATEGORIAS_PROIBIDAS = frozenset({"Cc", "Cf", "Co", "Cs", "Cn", "Zl", "Zp"})


def check_texto_visivel(texto: str) -> str:
    if any(unicodedata.category(caractere) in CATEGORIAS_PROIBIDAS for caractere in texto):
        raise ValueError("texto com caractere de controle ou invisível")
    return texto


def check_data(texto: str) -> str:
    date.fromisoformat(texto)
    return texto


Identificador = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]
Data = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"), AfterValidator(check_data)]
Horario = Annotated[str, StringConstraints(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Instante = Annotated[
    str,
    StringConstraints(
        pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$"
    ),
]
TextoCurto = Annotated[str, StringConstraints(max_length=80), AfterValidator(check_texto_visivel)]
TextoLongo = Annotated[str, StringConstraints(max_length=300), AfterValidator(check_texto_visivel)]
Fuso = Annotated[str, StringConstraints(pattern=r"^[A-Za-z_]{1,30}/[A-Za-z_]{1,30}$")]


class Modelo(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True, populate_by_name=True)
