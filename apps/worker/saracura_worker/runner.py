"""Executa a coleta de uma fonte de ponta a ponta: requisições → decodificação → parse → validação → gravação."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import psycopg
from psycopg.rows import dict_row

from . import sink
from .connectors import decoder_for
from .http import FetchError, RawResponse, fetch
from .mapping import MappingError
from .models import ExternalAlert, Observation, ParseResult, RiskAreaRecord
from .parsers import parse_for_target
from .sources import Source, SourceConfigError, build_requests
from .validate import validate

log = logging.getLogger("saracura.runner")

MAX_PAGES = 500
Fetcher = Callable[..., RawResponse]


@dataclass
class RunReport:
    slug: str
    status: str  # ok | sem_mudanca | erro
    records: int = 0
    written: int = 0
    rejected: int = 0
    errors: list[str] | None = None
    sample_rejections: list[str] | None = None


def collect(source: Source, now: datetime, fetcher: Fetcher = fetch) -> tuple[ParseResult, list[RawResponse], list[str]]:
    """Busca e interpreta tudo de uma fonte, sem gravar. Também é o "pré-visualizar" da tela de admin."""
    decode = decoder_for(source.kind)
    result = ParseResult()
    responses: list[RawResponse] = []
    errors: list[str] = []

    start, page = 0, 0
    while True:
        page_records = 0
        for req in build_requests(source, now, start_index=start):
            try:
                raw = fetcher(req.url, headers=req.headers, timeout=source.timeout_seconds)
                records = decode(raw.body, source.mapping)
            except (FetchError, MappingError) as exc:
                errors.append(str(exc))
                continue
            responses.append(raw)
            page_records = max(page_records, len(records))
            result.extend(parse_for_target(source.target, records, source.mapping, source.provedor))
        page += 1
        if not source.page_size or page_records < source.page_size or page >= MAX_PAGES:
            break
        start += source.page_size
    return result, responses, errors


def run_source(conn: psycopg.Connection, source: Source, now: datetime | None = None,
               fetcher: Fetcher = fetch) -> RunReport:
    now = now or datetime.now(UTC)
    started = datetime.now(UTC)
    try:
        parsed, responses, errors = collect(source, now, fetcher)
    except (SourceConfigError, ValueError) as exc:
        sink.record_run(conn, source_id=source.id, started_at=started, status="erro", http_status=None,
                        records=0, rejected=0, latency_ms=None, content_hash=None, newest_ts=None, error=str(exc))
        conn.commit()
        return RunReport(source.slug, "erro", errors=[str(exc)])

    if not responses:
        sink.record_run(conn, source_id=source.id, started_at=started, status="erro",
                        http_status=_status_from(errors), records=0, rejected=0, latency_ms=None,
                        content_hash=None, newest_ts=None, error="; ".join(errors[:5]))
        conn.commit()
        return RunReport(source.slug, "erro", errors=errors)

    content_hash = hashlib.sha256("".join(r.sha256 for r in responses).encode()).hexdigest()
    latency = max(r.latency_ms for r in responses)
    if content_hash == sink.last_hash(conn, source.id):
        sink.record_run(conn, source_id=source.id, started_at=started, status="sem_mudanca",
                        http_status=responses[-1].status, records=0, rejected=0, latency_ms=latency,
                        content_hash=content_hash, newest_ts=None, error="; ".join(errors[:5]) or None)
        conn.commit()
        return RunReport(source.slug, "sem_mudanca", errors=errors or None)

    max_age = timedelta(hours=source.params.get("max_age_hours", 24 * 90))
    checked = validate(parsed, now, max_age=max_age)

    written = 0
    obs = [r for r in checked.records if isinstance(r, Observation)]
    alerts = [r for r in checked.records if isinstance(r, ExternalAlert)]
    areas = [r for r in checked.records if isinstance(r, RiskAreaRecord)]
    if obs:
        written += sink.insert_observations(conn, obs, source.id)
    if checked.readings:
        sink.mark_readings(conn, checked.readings)
    if alerts:
        written += sink.upsert_alerts(conn, alerts, source.id)
    if areas:
        ok, unresolved = sink.upsert_risk_areas(conn, areas, source.id)
        written += ok
        if unresolved:
            errors.append(f"{unresolved} áreas sem município correspondente na base IBGE")

    sink.record_run(conn, source_id=source.id, started_at=started, status="ok",
                    http_status=responses[-1].status, records=len(checked.records),
                    rejected=len(checked.rejected), latency_ms=latency, content_hash=content_hash,
                    newest_ts=checked.newest_ts(now), error="; ".join(errors[:5]) or None)
    conn.commit()
    return RunReport(source.slug, "ok", records=len(checked.records), written=written,
                     rejected=len(checked.rejected), errors=errors or None,
                     sample_rejections=[f"{r.motivo}: {r.trecho}" for r in checked.rejected[:5]])


def _status_from(errors: list[str]) -> int | None:
    for e in errors:
        if "HTTP " in e:
            try:
                return int(e.rsplit("HTTP ", 1)[1].split()[0])
            except ValueError:
                pass
    return None


DUE_SQL = """
select s.* from data_sources s
left join source_health h on h.source_id = s.id
left join source_health main on main.source_id = s.fallback_of
where s.enabled
  and (h.last_run_at is null or h.last_run_at < now() - make_interval(secs => s.interval_seconds))
  -- fonte reserva só roda quando a principal está atrasada ou falhando
  and (s.fallback_of is null or main.saude in ('atrasada', 'sem_dados') or main.last_status = 'erro')
  and s.interval_seconds between %(de)s and %(ate)s
order by s.interval_seconds
"""


# Fonte com intervalo de 1 dia ou mais (setores do SGB, semanal) é carga pesada: vai no job de cargas (50 min),
# não no ciclo de 5 min, que ela estourava e travava a chuva (a fonte vencida tentava de novo a cada ciclo)
CARGA_S = 86400


def load_sources(conn: psycopg.Connection, *, slug: str | None = None, due_only: bool = False,
                 de: int = 0, ate: int = 2**31 - 1) -> list[Source]:
    with conn.cursor(row_factory=dict_row) as cur:
        if slug:
            cur.execute("select * from data_sources where slug = %s", (slug,))
        elif due_only:
            cur.execute(DUE_SQL, {"de": de, "ate": ate})
        else:
            cur.execute("select * from data_sources where enabled order by slug")
        return [Source.from_row(r) for r in cur.fetchall()]


def run_due(conn: psycopg.Connection, fetcher: Fetcher = fetch, *, cargas: bool | None = None) -> list[RunReport]:
    """cargas=False: só tempo real (ciclo); True: só as de 1 dia ou mais (job de cargas); None: todas."""
    de, ate = (0, CARGA_S - 1) if cargas is False else (CARGA_S, 2**31 - 1) if cargas else (0, 2**31 - 1)
    reports = []
    for source in load_sources(conn, due_only=True, de=de, ate=ate):
        report = run_source(conn, source, fetcher=fetcher)
        log.info("%s: %s (%s registros, %s rejeitados)", report.slug, report.status, report.records,
                 report.rejected)
        reports.append(report)
    if any(r.status == "ok" for r in reports):
        sink.refresh_state(conn)
        conn.commit()
    return reports
