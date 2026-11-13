"""El Niño e La Niña: índice ONI (Oceanic Niño Index) do Climate Prediction Center da NOAA, domínio público.

Um arquivo de texto pequeno (~30 KB) com a anomalia da temperatura do mar na região Niño 3.4, em médias móveis de
3 meses, de 1950 até o último trimestre fechado. A NOAA publica uma vez por mês (perto do dia 10). O worker confere
uma vez por semana, dentro das cargas de hora em hora, e grava só o que mudou; "python -m saracura_worker el-nino"
força agora.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

import psycopg

from .http import FetchError, RawResponse, fetch

log = logging.getLogger("saracura.enso")

URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
RECARGA_DIAS = 7
ESPERA_S = 24 * 3600  # depois de uma tentativa (certa ou não), só tenta de novo em 24 h

# trimestre móvel -> mês central
TRIMESTRES = ("DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ")
_LINHA = re.compile(r"^\s*([A-Z]{3})\s+(\d{4})\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$")

_tentado_em = -ESPERA_S


@dataclass(frozen=True)
class Oni:
    ano: int
    mes: int
    trimestre: str
    total: float
    anomalia: float


def parse_oni(body: bytes) -> list[Oni]:
    """Linhas "SEAS YR TOTAL ANOM". Ignora cabeçalho, linhas em branco e trimestre desconhecido."""
    out: list[Oni] = []
    for linha in body.decode("utf-8", "replace").splitlines():
        m = _LINHA.match(linha)
        if not m or m[1] not in TRIMESTRES:
            continue
        anomalia = float(m[4])
        if not -5 < anomalia < 5:  # valor de preenchimento (-99.9) ou erro de formato
            continue
        out.append(Oni(int(m[2]), TRIMESTRES.index(m[1]) + 1, m[1], float(m[3]), anomalia))
    return out


def gravar(conn: psycopg.Connection, linhas: list[Oni]) -> int:
    """Upsert por (ano, mês); só reescreve a linha se o valor mudou (a NOAA revisa os últimos meses)."""
    with conn.cursor() as cur:
        cur.executemany(
            """
            insert into enso_oni (ano, mes, trimestre, total, anomalia, atualizado_em)
            values (%s, %s, %s, %s, %s, now())
            on conflict (ano, mes) do update
              set trimestre = excluded.trimestre, total = excluded.total, anomalia = excluded.anomalia,
                  atualizado_em = now()
              where enso_oni.anomalia is distinct from excluded.anomalia
                 or enso_oni.total is distinct from excluded.total
            """,
            [(o.ano, o.mes, o.trimestre, o.total, o.anomalia) for o in linhas],
        )
        cur.execute("update enso_oni set atualizado_em = now() where (ano, mes) = (%s, %s)",
                    (linhas[-1].ano, linhas[-1].mes))  # marca a conferência, mesmo sem mudança
    return len(linhas)


def coletar(conn: psycopg.Connection, fetcher: Callable[..., RawResponse] = fetch, forcar: bool = False) -> dict:
    """Baixa o ONI se a última conferência tem mais de 7 dias (ou a tabela está vazia)."""
    global _tentado_em
    rep = {"trimestres": 0, "erros": 0}
    with conn.cursor() as cur:
        cur.execute("select to_regclass('public.enso_oni') is not null")
        if not cur.fetchone()[0]:  # antes da migration 38
            return rep
        cur.execute("select coalesce(max(atualizado_em) > now() - make_interval(days => %s), false) from enso_oni",
                    (RECARGA_DIAS,))
        recente = cur.fetchone()[0]
    conn.commit()
    agora = time.monotonic()
    if not forcar and (recente or agora - _tentado_em < ESPERA_S):
        return rep
    _tentado_em = agora
    try:
        linhas = parse_oni(fetcher(URL, timeout=60).body)
        if len(linhas) < 600:  # arquivo cortado ou formato novo: não mexe na série boa
            raise ValueError(f"só {len(linhas)} trimestres no arquivo do ONI")
        rep["trimestres"] = gravar(conn, linhas)
        conn.commit()
        log.info("ONI: %s (último %s %s: %+.1f)", rep, linhas[-1].trimestre, linhas[-1].ano, linhas[-1].anomalia)
    except (FetchError, ValueError) as exc:
        conn.rollback()
        log.warning("ONI da NOAA: %s", exc)
        rep["erros"] += 1
    return rep
