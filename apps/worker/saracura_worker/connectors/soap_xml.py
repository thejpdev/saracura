"""Serviços XML/SOAP antigos (telemetria da ANA). Ignora namespaces e transforma cada
elemento `record_tag` em um dict {filho: texto}.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET

from ..mapping import MappingError


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def decode(body: bytes, mapping: dict) -> list[dict]:
    record_tag = mapping.get("record_tag")
    if not record_tag:
        raise MappingError("mapping soap_xml precisa de record_tag")
    try:
        root = ET.fromstring(body)
    except ET.ParseError as exc:
        raise MappingError(f"XML inválido: {exc}") from exc
    out = []
    for el in root.iter():
        if _local(el.tag) == record_tag:
            out.append({_local(child.tag): (child.text or "").strip() for child in el})
    return out
