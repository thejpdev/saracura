"""Ponta a ponta contra um Postgres com as migrations aplicadas.

Roda só quando SARACURA_TEST_DATABASE_URL aponta para um banco descartável
(ver supabase/tests/README.md). Nunca apontar para o Supabase de produção.
"""

from __future__ import annotations

import os

import psycopg
import pytest
from conftest import NOW, FakeFetcher, fixture_bytes

from saracura_worker import catalog, sink
from saracura_worker.runner import load_sources, run_source

DB_URL = os.environ.get("SARACURA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="SARACURA_TEST_DATABASE_URL não definida")

FETCHER_ROUTES = {
    "getJson2.php?uf=SP": fixture_bytes("cemaden_sp.json"),
    "getJson2.php": b"[]",
    "avisos/ativos": fixture_bytes("inmet_avisos.json"),
    "ServiceANA.asmx": fixture_bytes("ana_telemetria.xml"),
    "startIndex=0": fixture_bytes("sgb_risco.geojson"),
}


@pytest.fixture
def conn():
    with psycopg.connect(DB_URL) as c:
        with c.cursor() as cur:
            cur.execute("truncate data_sources, source_runs, stations, observations, external_alerts, "
                        "risk_areas, station_latest, area_metrics_now cascade")
            cur.execute("""
                insert into municipalities (ibge_code, nome, uf, slug, geom) values
                  ('3513801', 'Diadema', 'SP', 'diadema-sp',
                   st_multi(st_makeenvelope(-46.66, -23.73, -46.58, -23.65, 4326))),
                  ('4321600', 'Tramandaí', 'RS', 'tramandai-rs',
                   st_multi(st_makeenvelope(-50.25, -30.05, -50.05, -29.90, 4326)))
                on conflict do nothing
            """)
        c.commit()
        yield c


def by_slug(conn, slug):
    [src] = load_sources(conn, slug=slug)
    return src


def test_catalogo_sync_nao_sobrescreve_edicao(conn):
    assert len(catalog.sync(conn)) == 4
    with conn.cursor() as cur:
        cur.execute("update data_sources set interval_seconds = 1200 where slug = 'inmet-avisos'")
    conn.commit()
    assert catalog.sync(conn) == []
    assert by_slug(conn, "inmet-avisos").interval_seconds == 1200
    assert "inmet-avisos" in catalog.sync(conn, force=True)
    assert by_slug(conn, "inmet-avisos").interval_seconds == 300


def test_coleta_ponta_a_ponta(conn):
    catalog.sync(conn)
    fetch = FakeFetcher(FETCHER_ROUTES)

    rep = run_source(conn, by_slug(conn, "cemaden-mapa-pluviometros"), NOW, fetcher=fetch)
    assert rep.status == "ok"
    assert rep.written == 16          # 2 estações com 8 acumulados cada
    assert rep.rejected == 1          # a estação só com "-"
    assert len(fetch.calls) == 27     # uma requisição por UF

    # mesma resposta de novo: não reprocessa
    rep2 = run_source(conn, by_slug(conn, "cemaden-mapa-pluviometros"), NOW, fetcher=fetch)
    assert rep2.status == "sem_mudanca"

    assert run_source(conn, by_slug(conn, "inmet-avisos"), NOW, fetcher=fetch).written == 1
    assert run_source(conn, by_slug(conn, "ana-telemetria"), NOW, fetcher=fetch).written == 5

    sgb = run_source(conn, by_slug(conn, "sgb-setorizacao-risco"), NOW, fetcher=fetch)
    assert sgb.written == 1  # a segunda área cita um município que não existe na base
    assert "sem município" in sgb.errors[0]

    with conn.cursor() as cur:
        cur.execute("select geom_precisao, ibge_code from stations where provedor = 'cemaden' and codigo = '4059'")
        assert cur.fetchone() == ("centroide_municipio", "3513801")
        cur.execute("select severidade, array_length(ibge_codes, 1), st_geometrytype(geom) from external_alerts")
        assert cur.fetchone() == ("alerta", 2, "ST_MultiPolygon")
        cur.execute("select ibge_code, grau, pessoas from risk_areas")
        assert cur.fetchone() == ("4321600", "muito_alto", 152)
        cur.execute("select slug, saude from source_health order by slug")
        health = dict(cur.fetchall())
    assert health["inmet-avisos"] == "ok"

    sink.refresh_state(conn)  # não pode quebrar com dados reais de formato
    conn.commit()


def test_fonte_fora_do_ar_registra_erro(conn):
    catalog.sync(conn)
    rep = run_source(conn, by_slug(conn, "inmet-avisos"), NOW, fetcher=FakeFetcher({}))
    assert rep.status == "erro"
    with conn.cursor() as cur:
        cur.execute("select status, http_status from source_runs")
        assert cur.fetchone() == ("erro", 404)
