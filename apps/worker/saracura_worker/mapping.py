"""Leitura de campos guiada pelo `mapping` de cada fonte (JSON salvo em data_sources).

É o que permite trocar nome de campo, formato de data ou fuso de uma fonte sem mexer em código.
"""

from __future__ import annotations

import unicodedata
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

DEFAULT_NULL_TOKENS = ("", "-", "--", "null", "None", "NaN")


class MappingError(ValueError):
    """Registro não pôde ser lido com o mapping configurado."""


def norm(text: Any) -> str:
    """Minúsculas, sem acento e com espaços colapsados: base para comparar textos de fontes."""
    s = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())


def get_path(obj: Any, path: str | None) -> Any:
    """Lê `a.b.0.c` de dicts/listas. `$` ou vazio devolve o próprio objeto."""
    if path in (None, "", "$"):
        return obj
    cur = obj
    for part in path.split("."):
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
            cur = cur[int(part)]
        else:
            return None
        if cur is None:
            return None
    return cur


def iter_records(payload: Any, spec: str | list[str] | None) -> list[Any]:
    """Junta os registros de um ou mais caminhos (ex.: ["hoje", "futuro"] nos avisos do INMET)."""
    paths = spec if isinstance(spec, list) else [spec]
    out: list[Any] = []
    for p in paths:
        found = get_path(payload, p)
        if isinstance(found, list):
            out.extend(found)
        elif isinstance(found, dict):
            out.append(found)
    return out


def is_null(value: Any, null_tokens: tuple[str, ...] | list[str] = DEFAULT_NULL_TOKENS) -> bool:
    return value is None or (isinstance(value, str) and value.strip() in null_tokens)


def to_float(value: Any, null_tokens=DEFAULT_NULL_TOKENS) -> float | None:
    if is_null(value, null_tokens):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip()
    if "," in s and "." not in s:  # decimal brasileiro
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError as exc:
        raise MappingError(f"valor numérico inválido: {value!r}") from exc


def to_int(value: Any, null_tokens=DEFAULT_NULL_TOKENS) -> int | None:
    f = to_float(value, null_tokens)
    return None if f is None else int(round(f))


def field_text(record: dict, spec: Any) -> str | None:
    """Spec pode ser o nome do campo ou {"field": ..., "map": {...}, "default": ...}."""
    if spec is None:
        return None
    if isinstance(spec, str):
        v = get_path(record, spec)
        if isinstance(v, list):  # ex.: "riscos" do INMET vem como lista de frases
            v = "; ".join(str(x).strip() for x in v if not is_null(x))
        return None if is_null(v) else str(v).strip()
    raw = get_path(record, spec["field"])
    if is_null(raw):
        return spec.get("default")
    if "map" in spec:
        table = {norm(k): v for k, v in spec["map"].items()}
        key = norm(raw)
        if key in table:
            return table[key]
        if "default" in spec:
            return spec["default"]
        raise MappingError(f"valor {raw!r} sem correspondência em map de {spec['field']}")
    return str(raw).strip()


def parse_ts(record: dict, spec: dict) -> datetime | None:
    """Spec: {"fields": [...], "formats": [...], "tz": "America/Sao_Paulo"}.

    Campos são unidos por espaço (ex.: data + hora). O resultado sai sempre em UTC.
    """
    parts = [get_path(record, f) for f in spec["fields"]]
    if any(is_null(p) for p in parts):
        return None
    text = " ".join(str(p).strip() for p in parts)
    formats = spec.get("formats") or [spec["format"]]
    tz = ZoneInfo(spec.get("tz", "UTC"))
    for fmt in formats:
        try:
            dt = datetime.strptime(text, fmt)
        except ValueError:
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=tz)
        return dt.astimezone(UTC)
    raise MappingError(f"data {text!r} não bate com nenhum formato {formats}")


def parse_date(record: dict, spec: Any) -> datetime | None:
    if spec is None:
        return None
    if isinstance(spec, str):
        spec = {"field": spec}
    return parse_ts(record, {"fields": [spec["field"]],
                             "formats": spec.get("formats", ["%Y-%m-%d", "%Y-%m-%dZ", "%d/%m/%Y"]),
                             "tz": spec.get("tz", "UTC")})
