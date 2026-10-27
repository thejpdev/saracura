"""Serviços WFS em GeoJSON (SGB/GeoServer). Cada feature vira um dict plano:
propriedades + "@id" (id da feature) + "@geometry" (geometria GeoJSON).
"""

from __future__ import annotations

import json

from ..mapping import MappingError


def decode(body: bytes, mapping: dict) -> list[dict]:
    try:
        payload = json.loads(body)
    except json.JSONDecodeError as exc:
        raise MappingError(f"WFS não devolveu GeoJSON: {exc}") from exc
    if payload.get("type") != "FeatureCollection":
        raise MappingError("WFS não devolveu FeatureCollection")
    out = []
    for feat in payload.get("features", []):
        props = dict(feat.get("properties") or {})
        props["@id"] = feat.get("id")
        props["@geometry"] = feat.get("geometry")
        out.append(props)
    return out
