"""Previsão do tempo do INMET para os municípios dos clientes.

O INMET publica por município: manhã, tarde e noite nos 2 primeiros dias e o dia inteiro nos 3 seguintes. É
texto ("Muitas nuvens com chuva isolada"), sem a quantidade em mm; daqui sai só uma classificação da chuva para
destacar os períodos na tela. Uma requisição por município (cerca de 250 KB), então só os acompanhados por algum
cliente, e no máximo a cada 3 horas (o INMET atualiza poucas vezes por dia).
"""

from __future__ import annotations

import json
import logging
import time
import unicodedata
from collections.abc import Callable
from datetime import date

import psycopg

from .http import FetchError, RawResponse, fetch

log = logging.getLogger("saracura.previsao")

URL = "https://apiprevmet3.inmet.gov.br/previsao/{ibge}"
INTERVALO_HORAS = 3
ESPERA_FALHA_S = 1800  # município que falhou só tenta de novo depois de 30 min

_falhou_em: dict[str, float] = {}
PERIODOS = ("manha", "tarde", "noite")


def _sem_acento(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def classificar(resumo: str | None) -> str:
    """sem | possivel | chuva | forte, pelo texto do INMET."""
    t = _sem_acento(resumo or "")
    if not any(p in t for p in ("chuv", "pancada", "garoa", "trovoada", "temporal", "tempestade")):
        return "sem"
    if "possibilidade" in t or "possivel" in t:
        return "possivel"
    if any(p in t for p in ("forte", "trovoada", "temporal", "tempestade", "intensa")):
        return "forte"
    return "chuva"


def _num(v: object) -> float | None:
    try:
        return float(v)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def parse(body: bytes, ibge: str) -> list[dict]:
    dias = json.loads(body).get(ibge) or {}
    out = []
    for dia_txt, v in dias.items():
        try:
            d, m, a = (int(x) for x in dia_txt.split("/"))
            dia = date(a, m, d)
        except ValueError:
            continue
        partes = [(p, v[p]) for p in PERIODOS if isinstance(v.get(p), dict)] or [("dia", v)]
        for periodo, p in partes:
            vento = " ".join(x for x in (p.get("int_vento"), p.get("dir_vento")) if x) or None
            out.append({
                "dia": dia, "periodo": periodo, "resumo": p.get("resumo") or None,
                "chuva": classificar(p.get("resumo")),
                "temp_min": _num(p.get("temp_min")), "temp_max": _num(p.get("temp_max")),
                "umidade_min": _num(p.get("umidade_min")), "umidade_max": _num(p.get("umidade_max")),
                "vento": vento,
            })
    return out


def gravar(conn: psycopg.Connection, ibge: str, periodos: list[dict], hoje: date) -> None:
    with conn.cursor() as cur:
        # a previsão nova substitui a anterior de hoje em diante; o passado fica para comparar com a chuva medida
        cur.execute("delete from forecasts where ibge_code = %s and dia >= %s", (ibge, hoje))
        cur.executemany("""
            insert into forecasts (ibge_code, dia, periodo, resumo, chuva, temp_min, temp_max,
                                   umidade_min, umidade_max, vento)
            values (%(ibge)s, %(dia)s, %(periodo)s, %(resumo)s, %(chuva)s, %(temp_min)s, %(temp_max)s,
                    %(umidade_min)s, %(umidade_max)s, %(vento)s)
            on conflict (ibge_code, dia, periodo) do update
              set resumo = excluded.resumo, chuva = excluded.chuva, temp_min = excluded.temp_min,
                  temp_max = excluded.temp_max, umidade_min = excluded.umidade_min,
                  umidade_max = excluded.umidade_max, vento = excluded.vento, coletado_em = now()
        """, [{**p, "ibge": ibge} for p in periodos if p["dia"] >= hoje])


def coletar(conn: psycopg.Connection, fetcher: Callable[..., RawResponse] = fetch, forcar: bool = False,
            hoje: date | None = None) -> dict[str, int]:
    """Atualiza a previsão dos municípios dos clientes que estão sem previsão nova há 3 h ou mais."""
    with conn.cursor() as cur:
        cur.execute("select to_regclass('public.forecasts') is not null")
        if not cur.fetchone()[0]:  # antes da migration 19
            return {"municipios": 0, "erros": 0}
        cur.execute("""
            select om.ibge_code, (now() at time zone 'America/Sao_Paulo')::date
            from (select distinct ibge_code from org_municipalities) om
            where %s or not exists (
              select 1 from forecasts f
              where f.ibge_code = om.ibge_code and f.coletado_em > now() - make_interval(hours => %s))
            order by 1
        """, (forcar, INTERVALO_HORAS))
        pendentes = cur.fetchall()
    ok = erros = 0
    for ibge, dia_br in pendentes:
        if not forcar and time.monotonic() - _falhou_em.get(ibge, -ESPERA_FALHA_S) < ESPERA_FALHA_S:
            continue
        try:
            periodos = parse(fetcher(URL.format(ibge=ibge), timeout=90).body, ibge)
            if not periodos:
                raise ValueError("resposta sem períodos")
        except (FetchError, ValueError, AttributeError, TypeError) as exc:
            log.warning("previsão %s: %s", ibge, exc)
            _falhou_em[ibge] = time.monotonic()
            erros += 1
            continue
        _falhou_em.pop(ibge, None)
        gravar(conn, ibge, periodos, hoje or dia_br)
        conn.commit()
        ok += 1
    return {"municipios": ok, "erros": erros}
