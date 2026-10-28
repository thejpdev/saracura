"""Ponta a ponta contra um Postgres com as migrations aplicadas.

Roda só quando SARACURA_TEST_DATABASE_URL aponta para um banco descartável
(ver supabase/tests/README.md). Nunca apontar para o Supabase de produção.
"""

from __future__ import annotations

import os

import psycopg
import pytest
from conftest import NOW, FakeFetcher, fixture_bytes

from saracura_worker import ana, catalog, sink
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
    assert rep.rejected == 0          # a estação só com "-" é leitura sem chuva, não erro
    assert len(fetch.calls) == 27     # uma requisição por UF

    # mesma resposta de novo: não reprocessa
    rep2 = run_source(conn, by_slug(conn, "cemaden-mapa-pluviometros"), NOW, fetcher=fetch)
    assert rep2.status == "sem_mudanca"

    assert run_source(conn, by_slug(conn, "inmet-avisos"), NOW, fetcher=fetch).written == 1
    assert run_source(conn, by_slug(conn, "ana-telemetria"), NOW, fetcher=fetch).written == 5

    sgb = run_source(conn, by_slug(conn, "sgb-setorizacao-risco"), NOW, fetcher=fetch)
    assert sgb.written == 2  # a segunda cita um município que não existe: entra pelo mapa
    assert not sgb.errors

    with conn.cursor() as cur:
        cur.execute("select geom_precisao, ibge_code from stations where provedor = 'cemaden' and codigo = '4059'")
        assert cur.fetchone() == ("centroide_municipio", "3513801")
        cur.execute("select severidade, array_length(ibge_codes, 1), st_geometrytype(geom) from external_alerts")
        assert cur.fetchone() == ("alerta", 2, "ST_MultiPolygon")
        cur.execute("select ibge_code, grau, pessoas from risk_areas order by pessoas desc")
        assert cur.fetchall() == [("4321600", "muito_alto", 152), ("4321600", "alto", 20)]
        # hora da última leitura, também da estação que veio só com "-" (a parada desde 2025 nem entra)
        cur.execute("select codigo, ultima_leitura is not null from stations where provedor = 'cemaden' order by codigo")
        assert cur.fetchall() == [("4059", True), ("8686", True)]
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


def test_inventario_ana(conn):
    catalog.sync(conn)
    with conn.cursor() as cur:
        cur.execute("insert into organizations (id, nome, kind, slug) values "
                    "('00000000-0000-0000-0000-0000000000a1', 'DC Tramandaí', 'prefeitura', 'dc-tramandai') "
                    "on conflict do nothing")
        cur.execute("insert into org_municipalities values ('00000000-0000-0000-0000-0000000000a1', '4321600') "
                    "on conflict do nothing")
    conn.commit()
    # estação sem coordenada fica de fora; a de Tramandaí (município de cliente) passa a ser coletada
    assert ana.sync_estacoes(conn, fixture_bytes("ana_estacoes.xml")) == {"inventario": 2, "coletadas": 1}
    with conn.cursor() as cur:
        cur.execute("select codigo, ibge_code, ativa, geom_precisao from stations where provedor = 'ana' order by codigo")
        assert cur.fetchall() == [("83700000", "3513801", False, "exata"), ("87399000", "4321600", True, "exata")]
    assert by_slug(conn, "ana-telemetria").params["iterate"]["codEstacao"] == ["87399000"]


def test_previsao_inmet(conn):
    from datetime import date

    from saracura_worker import previsao

    with conn.cursor() as cur:
        cur.execute("insert into municipalities (ibge_code, nome, uf, slug) values "
                    "('2916401', 'Itapetinga', 'BA', 'itapetinga-ba') on conflict do nothing")
        cur.execute("insert into organizations (id, nome, kind, slug) values "
                    "('00000000-0000-0000-0000-0000000000a2', 'DC Itapetinga', 'prefeitura', 'dc-itapetinga') "
                    "on conflict do nothing")
        cur.execute("insert into org_municipalities values ('00000000-0000-0000-0000-0000000000a2', '2916401') "
                    "on conflict do nothing")
        cur.execute("delete from forecasts")
    conn.commit()
    fetch = FakeFetcher({"previsao/2916401": fixture_bytes("inmet_previsao.json"), "previsao/": b"{}"})
    rep = previsao.coletar(conn, fetcher=fetch, forcar=True, hoje=date(2026, 10, 29))
    assert rep["municipios"] == 1
    # dentro de 3 h não busca de novo
    calls = len(fetch.calls)
    previsao.coletar(conn, fetcher=fetch)
    assert len([c for c in fetch.calls[calls:] if "2916401" in c]) == 0
    with conn.cursor() as cur:
        # só de "hoje" (29/10) em diante: 3 períodos de 29/10 + 3 dias inteiros
        cur.execute("select count(*), min(dia), max(chuva) filter (where periodo = 'noite') "
                    "from forecasts where ibge_code = '2916401'")
        assert cur.fetchone() == (6, date(2026, 10, 29), "chuva")


def test_locais_cnes_cnefe(conn):
    from saracura_worker import locais

    with conn.cursor() as cur:
        cur.execute("insert into municipalities (ibge_code, nome, uf, slug) values "
                    "('2916401', 'Itapetinga', 'BA', 'itapetinga-ba') on conflict do nothing")
        cur.execute("insert into organizations (id, nome, kind, slug) values "
                    "('00000000-0000-0000-0000-0000000000a2', 'DC Itapetinga', 'prefeitura', 'dc-itapetinga') "
                    "on conflict do nothing")
        cur.execute("insert into org_municipalities values ('00000000-0000-0000-0000-0000000000a2', '2916401') "
                    "on conflict do nothing")
        cur.execute("delete from exposed_assets")
        # um local que saiu da base some na próxima carga; o cadastrado pela equipe fica
        cur.execute("insert into exposed_assets (ibge_code, tipo, nome, origem, origem_id, geom, updated_at) values "
                    "('2916401', 'saude', 'Fechou', 'cnes', '999', st_setsrid(st_makepoint(-40.25, -15.25), 4326), "
                    "now() - interval '40 days')")
        cur.execute("insert into exposed_assets (org_id, ibge_code, tipo, nome, origem, geom) values "
                    "('00000000-0000-0000-0000-0000000000a2', '2916401', 'abrigo', 'Ginásio', 'propria', "
                    "st_setsrid(st_makepoint(-40.25, -15.25), 4326))")
    conn.commit()
    locais._tentado_em.clear()
    fetch = FakeFetcher({
        "cnes_estabelecimentos.zip": fixture_bytes("cnes_estabelecimentos.zip"),
        "2916401_ITAPETINGA.zip": fixture_bytes("cnefe_2916401.zip"),
        "29_BA/": fixture_bytes("cnefe_ba.html"),
        "Municipio/": fixture_bytes("cnefe_raiz.html"),
    })
    rep = locais.coletar(conn, fetcher=fetch, ibges=["2916401"])
    assert rep["municipios"] == 1 and rep["erros"] == 0
    assert rep["saude"] > 0 and rep["escolas"] > 0
    with conn.cursor() as cur:
        cur.execute("select tipo, origem, count(*) from exposed_assets group by 1, 2 order by 1, 2")
        tem = {(t, o): n for t, o, n in cur.fetchall()}
    assert tem[("saude", "cnes")] == rep["saude"]
    assert tem[("escola", "cnefe")] == rep["escolas"]
    assert tem[("abrigo", "propria")] == 1
    with conn.cursor() as cur:
        cur.execute("select count(*) from exposed_assets where origem_id = '999'")
        assert cur.fetchone()[0] == 0
    # carga recente: não baixa de novo (nem o CNES do país, nem o CNEFE)
    calls = len(fetch.calls)
    locais._tentado_em.clear()
    assert locais.coletar(conn, fetcher=fetch, ibges=["2916401"])["municipios"] == 0
    assert len(fetch.calls) == calls


def test_desastres_atlas(conn):
    from saracura_worker import desastres

    with conn.cursor() as cur:
        cur.execute("insert into municipalities (ibge_code, nome, uf, slug) values "
                    "('3303906', 'Petrópolis', 'RJ', 'petropolis-rj') on conflict do nothing")
    conn.commit()
    lidos = list(desastres.parse_atlas(fixture_bytes("atlas_amostra.csv")))
    # a linha vazia sai; Salto Veloso (SC) é lido, mas não entra no banco sem o município cadastrado
    assert [d.ibge_code for d in lidos].count("3303906") == 3 and len(lidos) == 4
    assert desastres.gravar(conn, lidos) == 3
    conn.commit()
    with conn.cursor() as cur:
        cur.execute("select municipality_disasters('3303906')")
        r = cur.fetchone()[0]
    assert r["total"] == 3 and len(r["por_mes"]) == 12 and len(r["eventos"]) == 3
    assert r["eventos"][0]["data"] >= r["eventos"][-1]["data"]
    pagina = '<a href="/arquivos/2026/BD_Atlas_1991_2025_v1.1_2026.08.06_Consolidado.csv">CSV</a>'
    assert desastres.link_csv(pagina).endswith("/arquivos/2026/BD_Atlas_1991_2025_v1.1_2026.08.06_Consolidado.csv")
