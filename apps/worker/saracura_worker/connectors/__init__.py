"""Conectores por formato (`kind` em data_sources).

Cada conector só sabe decodificar um formato em uma lista de dicts. Para adicionar um formato
novo: escreva `decode(body, mapping) -> list[dict]` e registre em CONNECTORS.
"""

from __future__ import annotations

from collections.abc import Callable

from . import rest_json, soap_xml, wfs

Decoder = Callable[[bytes, dict], list[dict]]

CONNECTORS: dict[str, Decoder] = {
    "rest_json": rest_json.decode,
    "wfs": wfs.decode,
    "soap_xml": soap_xml.decode,
}


def decoder_for(kind: str) -> Decoder:
    try:
        return CONNECTORS[kind]
    except KeyError:
        raise ValueError(f"conector não implementado para kind={kind!r}") from None
