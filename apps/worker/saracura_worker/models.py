"""Tipos que circulam entre conectores, validação e gravação.

Todo conector devolve um ParseResult com registros destes tipos. O resto do worker
não sabe de onde o dado veio.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass(frozen=True)
class StationRef:
    provedor: str
    codigo: str
    nome: str | None = None
    tipo: str | None = None
    ibge_code: str | None = None
    lat: float | None = None
    lon: float | None = None


@dataclass(frozen=True)
class Observation:
    station: StationRef
    variavel: str
    ts: datetime  # sempre com fuso (UTC após normalização)
    valor: float


@dataclass(frozen=True)
class Reading:
    """A estação mandou uma leitura nesta hora, com ou sem valor. Sem valor no CEMADEN quer dizer sem chuva."""

    station: StationRef
    ts: datetime


@dataclass(frozen=True)
class ExternalAlert:
    provedor: str
    codigo_externo: str
    inicio: datetime
    fim: datetime | None
    severidade: str  # alert_level
    evento: str | None = None
    descricao: str | None = None
    ibge_codes: tuple[str, ...] = ()
    geometry: dict[str, Any] | None = None  # GeoJSON
    raw: dict[str, Any] | None = None


@dataclass(frozen=True)
class RiskAreaRecord:
    origem_id: str
    grau: str  # risk_grade
    geometry: dict[str, Any]
    ibge_code: str | None = None
    municipio: str | None = None  # usado para resolver o código IBGE quando a fonte não traz
    uf: str | None = None
    pessoas: int | None = None
    domicilios: int | None = None
    edificacoes: int | None = None
    data_referencia: datetime | None = None
    tipologia: str | None = None
    cobrade: tuple[str, ...] = ()
    descricao: str | None = None


Record = Observation | ExternalAlert | RiskAreaRecord


@dataclass(frozen=True)
class Rejected:
    motivo: str
    trecho: str  # pedaço do registro original, para depuração


@dataclass
class ParseResult:
    records: list[Record] = field(default_factory=list)
    rejected: list[Rejected] = field(default_factory=list)
    readings: list[Reading] = field(default_factory=list)

    def extend(self, other: ParseResult) -> None:
        self.records.extend(other.records)
        self.rejected.extend(other.rejected)
        self.readings.extend(other.readings)

    def newest_ts(self, now: datetime | None = None) -> datetime | None:
        """Hora do dado mais novo. Aviso pode começar no futuro: com `now`, o resultado nunca passa dele."""
        stamps = [r.ts for r in self.records if isinstance(r, Observation)]
        stamps += [r.inicio for r in self.records if isinstance(r, ExternalAlert)]
        if not stamps:
            return None
        return min(max(stamps), now) if now else max(stamps)
