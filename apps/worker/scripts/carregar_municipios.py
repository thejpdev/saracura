"""Carrega os 5.571 municípios do IBGE (código, nome, UF, slug e malha) em public.municipalities.

Uso (com DATABASE_URL no ambiente):
    python scripts/carregar_municipios.py

Idempotente: insert ... on conflict do update. Não apaga nada e não mexe em populacao_2022.
Malha na qualidade "minima" (suficiente para resolver município de pontos e polígonos).
"""

from __future__ import annotations

import json
import os
import re
import sys

import psycopg

from saracura_worker.http import fetch
from saracura_worker.mapping import norm

IBGE = "https://servicodados.ibge.gov.br/api"
MUNICIPIOS_URL = f"{IBGE}/v1/localidades/municipios?view=nivelado"
MALHA_URL = (f"{IBGE}/v3/malhas/estados/{{uf}}?formato=application/vnd.geo+json"
             "&intrarregiao=municipio&qualidade=minima")

UPSERT = """
insert into municipalities as m (ibge_code, nome, uf, slug, geom)
values (%(code)s, %(nome)s, %(uf)s, %(slug)s,
        case when %(geom)s::text is null then null
             else st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(%(geom)s::text), 4326)), 3))
        end)
on conflict (ibge_code) do update set
  nome = excluded.nome,
  uf   = excluded.uf,
  slug = excluded.slug,
  geom = coalesce(excluded.geom, m.geom)
"""


def slugify(nome: str, uf: str) -> str:
    """Ex.: "Petrópolis", "RJ" -> "petropolis-rj"; "Alta Floresta D'Oeste" -> "alta-floresta-doeste-ro"."""
    base = re.sub(r"[^a-z0-9]+", "-", norm(nome).replace("'", "")).strip("-")
    return f"{base}-{uf.lower()}"


def main() -> None:
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("defina DATABASE_URL")

    municipios = json.loads(fetch(MUNICIPIOS_URL, timeout=60).body)
    rows = {
        str(m["municipio-id"]): {
            "code": str(m["municipio-id"]),
            "nome": m["municipio-nome"],
            "uf": m["UF-sigla"],
            "slug": slugify(m["municipio-nome"], m["UF-sigla"]),
            "geom": None,
        }
        for m in municipios
    }
    print(f"IBGE: {len(rows)} municípios")

    for uf in sorted({r["uf"] for r in rows.values()}):
        malha = json.loads(fetch(MALHA_URL.format(uf=uf), timeout=120).body)
        for feat in malha["features"]:
            code = str(feat["properties"]["codarea"])
            if code in rows:
                rows[code]["geom"] = json.dumps(feat["geometry"])
        print(f"  malha {uf}: {len(malha['features'])} polígonos")

    sem_malha = [r["code"] for r in rows.values() if r["geom"] is None]
    if sem_malha:
        print(f"sem malha: {len(sem_malha)} ({', '.join(sem_malha[:10])})")

    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.executemany(UPSERT, list(rows.values()))
        conn.commit()
        cur.execute("select count(*), count(geom) from municipalities")
        total, com_geom = cur.fetchone()
    print(f"municipalities: {total} linhas, {com_geom} com geometria")


if __name__ == "__main__":
    main()
