"""Histórico de desastres por município: Atlas Digital de Desastres no Brasil (MIDR).

Um CSV nacional (~1991 até o ano passado, uns 76 mil registros), em latin-1 e separado por ";". O nome do
arquivo muda a cada versão, então o link sai da página de downloads. Recarga a cada 30 dias (o Atlas é
atualizado uma vez por ano); "python -m saracura_worker desastres" força agora.
"""

from __future__ import annotations

import csv
import io
import logging
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import date
from urllib.parse import urljoin

import psycopg

from .http import FetchError, RawResponse, fetch

log = logging.getLogger("saracura.desastres")

PAGINA = "https://atlasdigital.mdr.gov.br/paginas/downloads.xhtml"
RECARGA_DIAS = 30
ESPERA_S = 24 * 3600  # depois de uma tentativa (certa ou não), só tenta de novo em 24 h

_tentado_em = -ESPERA_S


@dataclass(frozen=True)
class Desastre:
    protocolo: str
    ibge_code: str
    data_evento: date
    cobrade: str | None
    tipologia: str | None
    grupo: str | None
    status: str | None
    mortos: int
    feridos: int
    desabrigados: int
    desalojados: int
    desaparecidos: int
    afetados: int
    moradias_danificadas: int
    moradias_destruidas: int
    danos_materiais: float
    prejuizos: float


def _int(v: str | None) -> int:
    try:
        return max(0, int(float((v or "0").replace(",", "."))))
    except ValueError:
        return 0


def _num(v: str | None) -> float:
    try:
        return max(0.0, float((v or "0").replace(",", ".")))
    except ValueError:
        return 0.0


def _data(v: str | None) -> date | None:
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", (v or "").strip())
    if not m:
        return None
    try:
        return date(int(m[3]), int(m[2]), int(m[1]))
    except ValueError:
        return None


def _texto(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


def parse_atlas(body: bytes) -> Iterator[Desastre]:
    """Linhas do CSV do Atlas. Pula as sem protocolo, sem município ou sem data válida."""
    texto = body.decode("utf-8") if _utf8(body) else body.decode("latin-1")
    leitor = csv.DictReader(io.StringIO(texto.lstrip("﻿")), delimiter=";")
    if not leitor.fieldnames or "Protocolo_S2iD" not in leitor.fieldnames:
        raise ValueError(f"CSV do Atlas sem a coluna Protocolo_S2iD: {leitor.fieldnames[:5] if leitor.fieldnames else []}")
    for r in leitor:
        ibge = (r.get("Cod_IBGE_Mun") or "").strip()
        quando = _data(r.get("Data_Evento")) or _data(r.get("Data_Registro"))
        protocolo = (r.get("Protocolo_S2iD") or "").strip()
        if not protocolo or not re.fullmatch(r"\d{7}", ibge) or not quando:
            continue
        yield Desastre(
            protocolo=protocolo,
            ibge_code=ibge,
            data_evento=quando,
            cobrade=_texto(r.get("Cod_Cobrade")),
            tipologia=_texto(r.get("descricao_tipologia")),
            grupo=_texto(r.get("grupo_de_desastre")),
            status=_texto(r.get("Status")),
            mortos=_int(r.get("DH_MORTOS")),
            feridos=_int(r.get("DH_FERIDOS")),
            desabrigados=_int(r.get("DH_DESABRIGADOS")),
            desalojados=_int(r.get("DH_DESALOJADOS")),
            desaparecidos=_int(r.get("DH_DESAPARECIDOS")),
            afetados=_int(r.get("DH_total_danos_humanos_diretos")),
            moradias_danificadas=_int(r.get("DM_Uni Habita Danificadas")),
            moradias_destruidas=_int(r.get("DM_Uni Habita Destruidas")),
            danos_materiais=_num(r.get("DM_total_danos_materiais")),
            prejuizos=_num(r.get("PE_PLePR")),
        )


def _utf8(b: bytes) -> bool:
    try:
        b[:200_000].decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def link_csv(pagina: str) -> str:
    """O CSV consolidado mais recente listado na página de downloads."""
    links = re.findall(r'href="([^"]*BD_Atlas[^"]*\.csv)"', pagina, re.IGNORECASE)
    if not links:
        raise ValueError("link do CSV do Atlas não encontrado na página de downloads")
    return urljoin(PAGINA, sorted(links)[-1])


def gravar(conn: psycopg.Connection, desastres: list[Desastre]) -> int:
    """Substitui a base inteira: COPY numa temporária, upsert e remoção do que saiu do Atlas."""
    unicos = {d.protocolo: d for d in desastres}
    with conn.cursor() as cur:
        cur.execute("""
            create temp table _d (like disasters including defaults) on commit drop
        """)
        cols = ("protocolo", "ibge_code", "data_evento", "cobrade", "tipologia", "grupo", "status", "mortos", "feridos",
                "desabrigados", "desalojados", "desaparecidos", "afetados", "moradias_danificadas",
                "moradias_destruidas", "danos_materiais", "prejuizos")
        with cur.copy(f"copy _d ({', '.join(cols)}) from stdin") as cp:
            for d in unicos.values():
                cp.write_row(tuple(getattr(d, c) for c in cols))
        sets = ", ".join(f"{c} = excluded.{c}" for c in cols[1:])
        cur.execute(f"""
            insert into disasters ({', '.join(cols)}, atualizado_em)
            select {', '.join('d.' + c for c in cols)}, now()
            from _d d join municipalities m using (ibge_code)
            on conflict (protocolo) do update set {sets}, atualizado_em = now()
        """)
        n = cur.rowcount
        cur.execute("delete from disasters x where not exists (select 1 from _d d where d.protocolo = x.protocolo)")
    return n


def coletar(conn: psycopg.Connection, fetcher: Callable[..., RawResponse] = fetch, forcar: bool = False) -> dict:
    """Recarrega o Atlas se a base tem mais de 30 dias (ou nunca foi carregada)."""
    global _tentado_em
    rep = {"desastres": 0, "erros": 0}
    with conn.cursor() as cur:
        cur.execute("select to_regclass('public.disasters') is not null")
        if not cur.fetchone()[0]:  # antes da migration 26
            return rep
        cur.execute("select coalesce(max(atualizado_em) > now() - make_interval(days => %s), false) from disasters",
                    (RECARGA_DIAS,))
        recente = cur.fetchone()[0]
    conn.commit()
    agora = time.monotonic()
    if not forcar and (recente or agora - _tentado_em < ESPERA_S):
        return rep
    _tentado_em = agora
    try:
        url = link_csv(fetcher(PAGINA, timeout=60).body.decode("utf-8", "replace"))
        dados = list(parse_atlas(fetcher(url, timeout=900).body))
        if len(dados) < 1000:  # arquivo cortado ou formato novo: não apaga a base boa
            raise ValueError(f"só {len(dados)} registros no CSV do Atlas")
        rep["desastres"] = gravar(conn, dados)
        conn.commit()
        log.info("desastres: %s", rep)
    except (FetchError, ValueError, csv.Error) as exc:
        conn.rollback()
        log.warning("Atlas de desastres: %s", exc)
        rep["erros"] += 1
    return rep
