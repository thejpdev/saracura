"""APIs JSON (CEMADEN, avisos do INMET, IBGE...)."""

from __future__ import annotations

import json

from ..mapping import MappingError, iter_records


def decode(body: bytes, mapping: dict) -> list[dict]:
    try:
        payload = json.loads(body.decode(mapping.get("encoding", "utf-8")))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise MappingError(f"resposta não é JSON válido: {exc}") from exc
    return [r for r in iter_records(payload, mapping.get("records", "$")) if isinstance(r, dict)]
