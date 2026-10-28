"""Chuva prevista em mm: modelo IFS do ECMWF (ECMWF Open Data, CC BY 4.0).

O ECMWF publica 4 rodadas por dia (00, 06, 12 e 18 UTC), umas 8 horas depois da hora da rodada, com a chuva
acumulada desde o início ("tp", em metros) de 3 em 3 horas até 144 h, numa grade global de 0,25°. Cada passo é um
arquivo GRIB grande com todas as variáveis; o arquivo .index ao lado diz onde está a chuva, e só esse pedaço é
baixado (uns 400 KB por passo, 19 MB por rodada).

Para cada município dos clientes, a chuva é a média dos pontos da grade que caem dentro dele (ou o ponto mais
próximo, se o município é menor que a grade). Grava o acumulado de cada passo em rain_forecast; o banco tira dali
os mm de cada período da previsão.
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import psycopg

from .http import FetchError, RawResponse, fetch

log = logging.getLogger("saracura.chuva_prevista")

BASE = "https://data.ecmwf.int/forecasts"
PASSO_H = 3
HORIZONTE_H = 144
ATRASO_MIN_H = 6       # rodada mais nova que isso ainda não saiu
VERIFICA_S = 1800      # procura rodada nova a cada 30 min

_verificado_em = -VERIFICA_S


def url_passo(rodada: datetime, passo: int, ext: str) -> str:
    d, h = rodada.strftime("%Y%m%d"), rodada.strftime("%H")
    return f"{BASE}/{d}/{h}z/ifs/0p25/oper/{d}{h}0000-{passo}h-oper-fc.{ext}"


def faixa_tp(index: bytes) -> tuple[int, int]:
    """(início, tamanho) da chuva total no arquivo GRIB, pelo .index (uma linha JSON por campo)."""
    for linha in index.decode().splitlines():
        if not linha.strip():
            continue
        campo = json.loads(linha)
        if campo.get("param") == "tp":
            return int(campo["_offset"]), int(campo["_length"])
    raise ValueError("chuva total (tp) não está no índice")


def decodificar(grib: bytes):
    """Grade de chuva acumulada em mm, como matriz numpy [lat, lon], mais a origem e o espaçamento."""
    import eccodes
    import numpy as np

    h = eccodes.codes_new_from_message(grib)
    try:
        ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
        lat0 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees")
        lon0 = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        passo = eccodes.codes_get(h, "iDirectionIncrementInDegrees")
        if eccodes.codes_get(h, "jScansPositively"):
            raise ValueError("grade de sul para norte não esperada")
        valores = eccodes.codes_get_values(h)
    finally:
        eccodes.codes_release(h)
    grade = np.clip(np.asarray(valores, dtype=np.float64).reshape(nj, ni) * 1000.0, 0, None)
    return grade, lat0, (lon0 + 180) % 360 - 180, passo


def indices(pontos: list[tuple[float, float]], lat0: float, lon0: float, passo: float, ni: int):
    """Linha e coluna da grade mais perto de cada (lat, lon)."""
    import numpy as np

    lat = np.array([p[0] for p in pontos])
    lon = np.array([p[1] for p in pontos])
    j = np.rint((lat0 - lat) / passo).astype(int)
    i = np.rint((lon - lon0) / passo).astype(int) % ni
    return j, i


def pontos_municipios(conn: psycopg.Connection) -> dict[str, list[tuple[float, float]]]:
    """Pontos da grade de 0,25° dentro de cada município dos clientes; se nenhum, um ponto dentro do município."""
    with conn.cursor() as cur:
        cur.execute("""
            with m as (
              select ibge_code, geom, st_xmin(geom) x0, st_xmax(geom) x1, st_ymin(geom) y0, st_ymax(geom) y1
              from municipalities
              where geom is not null and ibge_code in (select ibge_code from org_municipalities)
            )
            select m.ibge_code, coalesce(
              (select array_agg(array[a / 4.0, b / 4.0])
               from generate_series(ceil(m.y0 * 4)::int, floor(m.y1 * 4)::int) a,
                    generate_series(ceil(m.x0 * 4)::int, floor(m.x1 * 4)::int) b
               where st_intersects(m.geom, st_setsrid(st_makepoint(b / 4.0, a / 4.0), 4326))),
              array[array[st_y(st_pointonsurface(m.geom)), st_x(st_pointonsurface(m.geom))]])
            from m
        """)
        return {ibge: [(float(a), float(b)) for a, b in pts] for ibge, pts in cur.fetchall()}


def rodada_disponivel(fetcher: Callable[..., RawResponse], agora: datetime) -> datetime | None:
    """A rodada mais nova com o último passo já publicado."""
    r = agora.replace(minute=0, second=0, microsecond=0) - timedelta(hours=ATRASO_MIN_H)
    r = r.replace(hour=r.hour - r.hour % 6)
    for _ in range(4):
        try:
            fetcher(url_passo(r, HORIZONTE_H, "index"), timeout=30, retries=0)
            return r
        except FetchError as exc:
            if exc.status != 404:
                raise
        r -= timedelta(hours=6)
    return None


def baixar(fetcher: Callable[..., RawResponse], rodada: datetime,
           pontos: dict[str, list[tuple[float, float]]]) -> dict[str, list[float]]:
    """Acumulado em mm por município em cada passo (o passo 0 é zero)."""
    acum: dict[str, list[float]] = {ibge: [0.0] for ibge in pontos}
    idx = None
    for passo in range(PASSO_H, HORIZONTE_H + 1, PASSO_H):
        ini, tam = faixa_tp(fetcher(url_passo(rodada, passo, "index"), timeout=60).body)
        resp = fetcher(url_passo(rodada, passo, "grib2"), timeout=120,
                       headers={"Range": f"bytes={ini}-{ini + tam - 1}"})
        grade, lat0, lon0, dg = decodificar(resp.body)
        if idx is None:
            idx = {ibge: indices(pts, lat0, lon0, dg, grade.shape[1]) for ibge, pts in pontos.items()}
        for ibge, (j, i) in idx.items():
            # acumulado nunca desce (arredondamento do modelo)
            acum[ibge].append(max(acum[ibge][-1], round(float(grade[j, i].mean()), 2)))
    return acum


def gravar(conn: psycopg.Connection, rodada: datetime, acum: dict[str, list[float]],
           pontos: dict[str, list[tuple[float, float]]]) -> int:
    with conn.cursor() as cur:
        cur.executemany("""
            insert into rain_forecast (ibge_code, rodada, passo_h, acum_mm, pontos, coletado_em)
            values (%s, %s, %s, %s, %s, now())
            on conflict (ibge_code) do update
              set rodada = excluded.rodada, passo_h = excluded.passo_h, acum_mm = excluded.acum_mm,
                  pontos = excluded.pontos, coletado_em = now()
        """, [(ibge, rodada, PASSO_H, valores, len(pontos[ibge])) for ibge, valores in acum.items()])
    return len(acum)


def coletar(conn: psycopg.Connection, fetcher: Callable[..., RawResponse] = fetch, forcar: bool = False,
            agora: datetime | None = None) -> dict:
    """Baixa a rodada nova do ECMWF, se houver, para os municípios dos clientes."""
    global _verificado_em
    rep: dict = {"municipios": 0, "rodada": None, "erros": 0}
    if not forcar and time.monotonic() - _verificado_em < VERIFICA_S:
        return rep
    _verificado_em = time.monotonic()
    with conn.cursor() as cur:
        cur.execute("select to_regclass('public.rain_forecast') is not null")
        if not cur.fetchone()[0]:  # antes da migration 28
            return rep
    try:
        import eccodes  # noqa: F401
    except ImportError:
        log.warning("chuva prevista: instale as dependências do worker (pip install -e .) para ler o GRIB do ECMWF")
        return rep
    pontos = pontos_municipios(conn)
    if not pontos:
        conn.commit()
        return rep
    try:
        rodada = rodada_disponivel(fetcher, agora or datetime.now(UTC))
        if rodada is None:
            raise ValueError("nenhuma rodada publicada nas últimas 24 h")
        rep["rodada"] = rodada.isoformat()
        with conn.cursor() as cur:
            cur.execute("select ibge_code from rain_forecast where rodada >= %s", (rodada,))
            prontos = {r[0] for r in cur.fetchall()}
        faltam = {k: v for k, v in pontos.items() if k not in prontos}
        conn.commit()
        if not faltam:
            return rep
        rep["municipios"] = gravar(conn, rodada, baixar(fetcher, rodada, faltam), faltam)
        conn.commit()
        log.info("chuva prevista: %s", rep)
    except (FetchError, ValueError, RuntimeError) as exc:
        conn.rollback()
        log.warning("chuva prevista (ECMWF): %s", exc)
        rep["erros"] += 1
    return rep
