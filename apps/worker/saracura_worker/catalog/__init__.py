"""Catálogo inicial de fontes públicas, versionado junto com o código.

`sync` só cria as fontes que ainda não existem no banco: o que a equipe editar pela tela de
admin (link, mapping, intervalo) não é sobrescrito, a menos que se use force=True.
"""

from __future__ import annotations

import json
from importlib import resources
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

FIELDS = ("slug", "nome", "provedor", "kind", "target", "endpoint", "params", "mapping",
          "interval_seconds", "notes")


def load(name: str = "fontes_publicas.json") -> list[dict[str, Any]]:
    return json.loads(resources.files(__package__).joinpath(name).read_text(encoding="utf-8"))


def sync(conn: psycopg.Connection, *, force: bool = False) -> list[str]:
    changed = []
    conflict = ("do update set " + ", ".join(f"{f} = excluded.{f}" for f in FIELDS if f != "slug")
                if force else "do nothing")
    with conn.cursor() as cur:
        for src in load():
            values = [Jsonb(src.get(f, {})) if f in ("params", "mapping") else src.get(f) for f in FIELDS]
            cur.execute(
                f"insert into data_sources ({', '.join(FIELDS)}) values ({', '.join(['%s'] * len(FIELDS))}) "
                f"on conflict (slug) {conflict} returning slug",
                values,
            )
            if cur.fetchone():
                changed.append(src["slug"])
    conn.commit()
    return changed
