"""Inventário das estações telemétricas da ANA.

A telemetria da ANA só responde uma estação por requisição, então não dá para coletar as ~5 mil a cada
15 minutos. O inventário entra inteiro no cadastro (nome e coordenada exata), e a coleta fica com as
estações dentro dos municípios acompanhados por algum cliente. Rodar de novo quando entrar município novo.
"""

from __future__ import annotations

import psycopg
from psycopg.types.json import Jsonb

from . import sink
from .connectors import decoder_for
from .http import fetch
from .mapping import to_float
from .models import StationRef

LISTA_URL = ("https://telemetriaws1.ana.gov.br/ServiceANA.asmx/ListaEstacoesTelemetricas"
             "?statusEstacoes=0&origem=0")
SLUG = "ana-telemetria"


def parse_inventario(body: bytes) -> list[StationRef]:
    out = []
    for rec in decoder_for("soap_xml")(body, {"record_tag": "Table"}):
        codigo, lat, lon = rec.get("CodEstacao"), to_float(rec.get("Latitude")), to_float(rec.get("Longitude"))
        if not codigo or lat is None or lon is None or rec.get("StatusEstacao") != "Ativo":
            continue
        out.append(StationRef("ana", codigo, nome=rec.get("NomeEstacao") or None, lat=lat, lon=lon))
    return out


def sync_estacoes(conn: psycopg.Connection, body: bytes | None = None) -> dict[str, int]:
    estacoes = parse_inventario(body if body is not None else fetch(LISTA_URL, timeout=120).body)
    sink.upsert_stations(conn, estacoes)
    with conn.cursor() as cur:
        # o inventário traz "MUNICÍPIO-UF" em texto; o código do IBGE sai da coordenada
        cur.execute("""
            update stations s set ibge_code = m.ibge_code
            from municipalities m
            where s.provedor = 'ana' and s.ibge_code is null and m.geom is not null and st_intersects(m.geom, s.geom)
        """)
        cur.execute("""
            select coalesce(array_agg(distinct s.codigo order by s.codigo), '{}')
            from stations s join org_municipalities om on om.ibge_code = s.ibge_code
            where s.provedor = 'ana'
        """)
        coletar: list[str] = cur.fetchone()[0]
        # só as coletadas ficam ativas: as outras não aparecem como "estação sem dado" nas páginas
        cur.execute("update stations set ativa = (codigo = any (%s)) where provedor = 'ana'", (coletar,))
        if coletar:
            cur.execute(
                "update data_sources set params = jsonb_set(params, '{iterate,codEstacao}', %s) where slug = %s",
                (Jsonb(coletar), SLUG),
            )
    conn.commit()
    return {"inventario": len(estacoes), "coletadas": len(coletar)}
