"""Carrega a população do Censo 2022 (IBGE, tabela 4714, variável 93) em municipalities.populacao_2022.

Uso (com DATABASE_URL no ambiente):
    python scripts/carregar_populacao.py

Idempotente: só faz update da coluna populacao_2022. Requer os municípios já carregados
(scripts/carregar_municipios.py). O site do IBGE costuma recusar acesso de fora do Brasil:
rode de uma máquina no país.
"""

from __future__ import annotations

import json
import os
import sys

import psycopg

from saracura_worker.http import fetch

POPULACAO_URL = ("https://servicodados.ibge.gov.br/api/v3/agregados/4714/periodos/2022/variaveis/93"
                 "?localidades=N6[all]")

UPDATE = "update municipalities set populacao_2022 = %s where ibge_code = %s"


def parse(body: bytes) -> dict[str, int]:
    """{"3303906": 278881, ...} a partir da resposta da API de agregados."""
    out: dict[str, int] = {}
    for variavel in json.loads(body):
        for resultado in variavel["resultados"]:
            for serie in resultado["series"]:
                valor = serie["serie"].get("2022")
                if valor and valor.isdigit():
                    out[str(serie["localidade"]["id"])] = int(valor)
    return out


def main() -> None:
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("defina DATABASE_URL")

    populacao = parse(fetch(POPULACAO_URL, timeout=120).body)
    print(f"IBGE: população de {len(populacao)} municípios ({sum(populacao.values()):,} pessoas)")
    if len(populacao) < 5000:
        sys.exit("resposta incompleta do IBGE; nada foi gravado")

    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.executemany(UPDATE, [(p, code) for code, p in populacao.items()])
        conn.commit()
        cur.execute("select count(*), count(populacao_2022) from municipalities")
        total, com_pop = cur.fetchone()
        print(f"banco: {com_pop} de {total} municípios com população")


if __name__ == "__main__":
    main()
