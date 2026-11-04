"""Gravação no Postgres/Supabase. Toda escrita é idempotente (upsert), então reprocessar é seguro."""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Sequence
from datetime import datetime

import psycopg

from .models import ExternalAlert, Observation, Reading, RiskAreaRecord, StationRef

log = logging.getLogger("saracura.sink")

RETENCAO_S = 3600


def upsert_stations(conn: psycopg.Connection, stations: Sequence[StationRef]) -> dict[tuple[str, str], str]:
    unique = {(s.provedor, s.codigo): s for s in stations}
    if not unique:
        return {}
    rows = list(unique.values())
    with conn.cursor() as cur:
        cur.execute(
            """
            insert into stations as s (provedor, codigo, nome, tipo, ibge_code, geom, geom_precisao)
            select t.provedor, t.codigo, t.nome, t.tipo,
                   -- ibge_code vem como char(7), o tipo da coluna: comparado como texto, o índice não serve e
                   -- cada estação varria os 5.570 municípios (5 s por rodada; com o tipo certo, 45 ms)
                   (select m.ibge_code from municipalities m where m.ibge_code = t.ibge_code),
                   case when t.lon is not null and t.lat is not null
                        then st_setsrid(st_point(t.lon, t.lat), 4326) end,
                   case when t.lon is not null and t.lat is not null then 'exata' else 'desconhecida' end
            from unnest(%s::text[], %s::text[], %s::text[], %s::text[], %s::char(7)[], %s::float8[], %s::float8[])
                 as t(provedor, codigo, nome, tipo, ibge_code, lon, lat)
            on conflict (provedor, codigo) do update set
              nome      = coalesce(excluded.nome, s.nome),
              tipo      = coalesce(excluded.tipo, s.tipo),
              ibge_code = coalesce(excluded.ibge_code, s.ibge_code),
              geom      = case when excluded.geom_precisao = 'exata' then excluded.geom else s.geom end,
              geom_precisao = case when excluded.geom_precisao = 'exata' then 'exata' else s.geom_precisao end
            -- a cada rodada vêm as mesmas estações: só regrava a que mudou (escrita em disco do banco)
            where (s.nome, s.tipo, s.ibge_code, s.geom, s.geom_precisao) is distinct from
                  (coalesce(excluded.nome, s.nome), coalesce(excluded.tipo, s.tipo),
                   coalesce(excluded.ibge_code, s.ibge_code),
                   case when excluded.geom_precisao = 'exata' then excluded.geom else s.geom end,
                   case when excluded.geom_precisao = 'exata' then 'exata' else s.geom_precisao end)
            """,
            (
                [r.provedor for r in rows], [r.codigo for r in rows], [r.nome for r in rows],
                [r.tipo for r in rows], [r.ibge_code for r in rows],
                [r.lon for r in rows], [r.lat for r in rows],
            ),
        )
        # o upsert só devolve as linhas gravadas: os ids de todas vêm à parte
        cur.execute(
            """
            select s.id, s.provedor, s.codigo
            from unnest(%s::text[], %s::text[]) as t(provedor, codigo)
            join stations s on s.provedor = t.provedor and s.codigo = t.codigo
            """,
            ([r.provedor for r in rows], [r.codigo for r in rows]),
        )
        ids = {(p, c): str(i) for i, p, c in cur.fetchall()}
        # Estação sem coordenada na fonte: posição aproximada no município, marcada como tal
        cur.execute(
            """
            update stations s set geom = st_pointonsurface(m.geom), geom_precisao = 'centroide_municipio'
            from municipalities m
            where s.geom is null and s.ibge_code = m.ibge_code and m.geom is not null
            """
        )
    return ids


def insert_observations(conn: psycopg.Connection, obs: Sequence[Observation], source_id: str) -> int:
    if not obs:
        return 0
    ids = upsert_stations(conn, [o.station for o in obs])
    with conn.cursor() as cur:
        cur.execute("create temp table if not exists _obs_in (station_id uuid, variavel text, ts timestamptz, "
                    "valor float8) on commit delete rows")
        with cur.copy("copy _obs_in (station_id, variavel, ts, valor) from stdin") as copy:
            for o in obs:
                copy.write_row((ids[(o.station.provedor, o.station.codigo)], o.variavel, o.ts, o.valor))
        cur.execute(
            """
            insert into observations as o (station_id, variavel, ts, valor, source_id)
            select distinct on (station_id, variavel, ts) station_id, variavel, ts, valor, %s from _obs_in
            on conflict (station_id, variavel, ts) do update set valor = excluded.valor, source_id = excluded.source_id
              where o.valor is distinct from excluded.valor
            """,
            (source_id,),
        )
        return cur.rowcount


def mark_readings(conn: psycopg.Connection, readings: Sequence[Reading]) -> int:
    """Hora da última leitura de cada estação, mesmo quando ela veio sem valor (sem chuva no CEMADEN)."""
    if not readings:
        return 0
    ids = upsert_stations(conn, [r.station for r in readings])
    last: dict[str, datetime] = {}
    for r in readings:
        sid = ids[(r.station.provedor, r.station.codigo)]
        last[sid] = max(last.get(sid, r.ts), r.ts)
    with conn.cursor() as cur:
        cur.execute(
            """
            update stations s set ultima_leitura = t.ts
            from unnest(%s::uuid[], %s::timestamptz[]) as t(id, ts)
            where s.id = t.id and (s.ultima_leitura is null or s.ultima_leitura < t.ts)
            """,
            (list(last), list(last.values())),
        )
        return cur.rowcount


def upsert_alerts(conn: psycopg.Connection, alerts: Sequence[ExternalAlert], source_id: str) -> int:
    n = 0
    with conn.cursor() as cur:
        for a in alerts:
            cur.execute(
                """
                insert into external_alerts as e (source_id, provedor, codigo_externo, evento, severidade, inicio, fim,
                                                  descricao, ibge_codes, geom, raw)
                values (%s, %s, %s, %s, %s::alert_level, %s, %s, %s, %s::char(7)[],
                        case when %s::text is null then null
                             else st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(%s::text), 4326)), 3)) end,
                        %s::jsonb)
                on conflict (provedor, codigo_externo) do update set
                  evento = excluded.evento, severidade = excluded.severidade, inicio = excluded.inicio,
                  fim = excluded.fim, descricao = excluded.descricao, ibge_codes = excluded.ibge_codes,
                  geom = excluded.geom, raw = excluded.raw, received_at = now()
                """,
                (
                    source_id, a.provedor, a.codigo_externo, a.evento, a.severidade, a.inicio, a.fim,
                    a.descricao, list(a.ibge_codes),
                    json.dumps(a.geometry) if a.geometry else None,
                    json.dumps(a.geometry) if a.geometry else None,
                    json.dumps(a.raw, ensure_ascii=False, default=str) if a.raw else None,
                ),
            )
            n += cur.rowcount
    return n


def upsert_risk_areas(conn: psycopg.Connection, areas: Sequence[RiskAreaRecord], source_id: str) -> tuple[int, int]:
    """Retorna (gravadas, sem_municipio). Resolve o IBGE por nome + UF quando a fonte não traz o código e,
    se o nome não bate com o IBGE, pelo município que contém o setor."""
    # executemany manda tudo em pipeline: uma ida e volta ao banco por lote, não por setor (são ~18 mil)
    with conn.cursor() as cur:
        cur.executemany(
                """
                with g as (
                  select st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(%(geom)s), 4326)), 3))
                         as geom
                ), mun as (
                  -- pelo código ou pelo nome; sem acerto, pelo município onde o setor está no mapa. Cada busca só
                  -- roda se a anterior não achou, e cada uma usa um índice (o código vai como char(7), o tipo da
                  -- coluna): antes o OR e o código em texto varriam os 5.570 municípios a cada setor.
                  select ibge_code from (select coalesce(
                    (select ibge_code from municipalities where ibge_code = %(ibge)s::char(7)),
                    (select ibge_code from municipalities
                     where %(ibge)s::text is null and uf = upper(%(uf)s) and norm_name(nome) = norm_name(%(municipio)s)
                     limit 1),
                    (select m.ibge_code from municipalities m, g
                     where m.geom is not null and st_intersects(m.geom, st_pointonsurface(g.geom))
                     limit 1)
                  ) as ibge_code) x
                  where ibge_code is not null
                )
                insert into risk_areas as r (origem, origem_id, source_id, ibge_code, grau, pessoas, domicilios,
                                             edificacoes, data_referencia, tipologia, cobrade, descricao, geom)
                select 'sgb', %(origem_id)s, %(source_id)s, mun.ibge_code, %(grau)s::risk_grade, %(pessoas)s,
                       %(domicilios)s, %(edificacoes)s, %(data_referencia)s, %(tipologia)s, %(cobrade)s,
                       %(descricao)s, g.geom
                from mun, g
                on conflict (origem, origem_id) do update set
                  grau = excluded.grau, pessoas = excluded.pessoas, domicilios = excluded.domicilios,
                  edificacoes = excluded.edificacoes, data_referencia = excluded.data_referencia,
                  tipologia = excluded.tipologia, cobrade = excluded.cobrade, descricao = excluded.descricao,
                  geom = excluded.geom, ativo = true
                """,
                [{
                    "ibge": a.ibge_code, "uf": a.uf, "municipio": a.municipio, "origem_id": a.origem_id,
                    "source_id": source_id, "grau": a.grau, "pessoas": a.pessoas, "domicilios": a.domicilios,
                    "edificacoes": a.edificacoes,
                    "data_referencia": a.data_referencia.date() if a.data_referencia else None,
                    "tipologia": a.tipologia, "cobrade": list(a.cobrade), "descricao": a.descricao,
                    "geom": json.dumps(a.geometry),
                } for a in areas],
            )
        written = max(cur.rowcount, 0)  # setor sem município não grava linha
    return written, len(areas) - written


def record_run(conn: psycopg.Connection, *, source_id: str, started_at: datetime, status: str,
               http_status: int | None, records: int, rejected: int, latency_ms: int | None,
               content_hash: str | None, newest_ts: datetime | None, error: str | None) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            insert into source_runs (source_id, started_at, finished_at, status, http_status, records, rejected,
                                     latency_ms, content_hash, newest_ts, error)
            values (%s, %s, now(), %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (source_id, started_at, status, http_status, records, rejected, latency_ms, content_hash,
             newest_ts, error[:2000] if error else None),
        )


def last_hash(conn: psycopg.Connection, source_id: str) -> str | None:
    with conn.cursor() as cur:
        cur.execute("select content_hash from source_runs where source_id = %s and status <> 'erro' "
                    "order by started_at desc limit 1", (source_id,))
        row = cur.fetchone()
        return row[0] if row else None


def heartbeat(conn: psycopg.Connection, *, iniciado_em: datetime, ciclos: int) -> None:
    """Batida do loop de produção: a página /status e o monitor externo sabem que o processo está vivo."""
    with conn.cursor() as cur:
        cur.execute(
            """
            insert into worker_heartbeat (id, batida_em, iniciado_em, ciclos) values (1, now(), %s, %s)
            on conflict (id) do update set batida_em = now(), iniciado_em = excluded.iniciado_em,
                                           ciclos = excluded.ciclos
            """,
            (iniciado_em, ciclos),
        )
    conn.commit()


_retencao_em = -RETENCAO_S


def retencao(conn: psycopg.Connection) -> None:
    """Apaga leituras velhas uma vez por hora: o banco fica abaixo do limite do plano grátis.

    Roda com as cargas (job de hora em hora). Na rodada de 5 min cada execução é um processo novo e o relógio
    abaixo não segurava nada: a retenção rodava a cada 5 min.
    """
    global _retencao_em
    if time.monotonic() - _retencao_em < RETENCAO_S:
        return
    with conn.cursor() as cur:
        cur.execute("select to_regprocedure('private.aplicar_retencao()') is not null")
        if not cur.fetchone()[0]:
            return
        cur.execute("select private.aplicar_retencao()")
        log.info("retenção: %s", cur.fetchone()[0])
    conn.commit()
    _retencao_em = time.monotonic()


def refresh_state(conn: psycopg.Connection) -> None:
    """Recalcula o "estado atual" que as telas leem. Chamado depois de cada rodada de coleta."""
    with conn.cursor() as cur:
        # Rodada a cada 5 min: o último dia de leituras basta (a função guarda só a leitura mais nova de cada uma)
        cur.execute("select refresh_station_latest(now() - interval '1 day')")
        cur.execute("select refresh_area_metrics()")
        # Histórico por hora (as leituras brutas expiram); refaz as últimas horas a cada rodada.
        cur.execute("select rollup_hourly(date_trunc('hour', now()) - interval '3 hours', now() + interval '1 hour')")
        # Total por dia de ontem e hoje (migration 30): só roda se a migration já foi aplicada.
        cur.execute("select to_regprocedure('rollup_daily(date, date)') is not null")
        if cur.fetchone()[0]:
            cur.execute("""select rollup_daily((now() at time zone 'America/Sao_Paulo')::date - 1,
                                              (now() at time zone 'America/Sao_Paulo')::date)""")
        # "Acontecendo agora" (migration 15): só roda se a migration já foi aplicada no banco.
        cur.execute("select to_regprocedure('record_public_events()') is not null")
        if cur.fetchone()[0]:
            cur.execute("select record_public_events()")
        # Nível de cada setor para cada cliente, ocorrências e fila de e-mail (migration 16)
        cur.execute("select to_regprocedure('evaluate_org_levels(uuid)') is not null")
        if cur.fetchone()[0]:
            cur.execute("select evaluate_org_levels()")
        # Rio que passou de uma cota do cliente: evento e e-mail (migration 27)
        cur.execute("select to_regprocedure('evaluate_river_alerts()') is not null")
        if cur.fetchone()[0]:
            cur.execute("select evaluate_river_alerts()")
        # Números do Brasil (página inicial): calculados aqui, uma vez por rodada, e o site só lê (migration 36)
        cur.execute("select to_regprocedure('private.atualizar_brasil()') is not null")
        if cur.fetchone()[0]:
            cur.execute("select private.atualizar_brasil()")
