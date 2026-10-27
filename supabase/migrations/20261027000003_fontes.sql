-- Saracura · catálogo de fontes, estações, observações e avisos externos
-- As fontes são configuração (tabela data_sources), não código. Ver docs/fontes.md.

create type source_kind   as enum ('rest_json', 'wfs', 'soap_xml', 'csv', 'manual_upload');
create type source_target as enum ('observations', 'external_alerts', 'risk_areas', 'exposed_assets');

create table data_sources (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  nome             text not null,
  provedor         text not null,                   -- cemaden, inmet, ana, sgb, ibge, <org>
  kind             source_kind not null,
  target           source_target not null,
  endpoint         text not null,                   -- aceita {placeholders}; ver docs/fontes.md
  params           jsonb not null default '{}',     -- iterate, window_hours, date_format, page_size...
  auth             jsonb not null default '{"type": "none"}',
  mapping          jsonb not null,                  -- como ler a resposta
  interval_seconds integer not null check (interval_seconds >= 60),
  timeout_seconds  integer not null default 30 check (timeout_seconds between 1 and 300),
  fallback_of      uuid references data_sources (id) on delete set null,
  owner_org_id     uuid references organizations (id) on delete cascade, -- nulo = fonte pública
  enabled          boolean not null default true,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint auth_type_valid check (auth ->> 'type' in ('none', 'bearer', 'basic', 'query_token')),
  -- segredos nunca ficam no banco: só a referência ao nome da variável de ambiente
  constraint auth_no_secret_value check (not (auth ? 'value' or auth ? 'password' or auth ? 'token'))
);
create trigger data_sources_updated_at before update on data_sources
  for each row execute function set_updated_at();

alter table risk_areas
  add constraint risk_areas_source_fk foreign key (source_id) references data_sources (id) on delete set null;

-- Histórico de cada coleta: base do monitor de saúde das fontes
create table source_runs (
  id           bigint generated always as identity primary key,
  source_id    uuid not null references data_sources (id) on delete cascade,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  status       text not null check (status in ('ok', 'sem_mudanca', 'erro')),
  http_status  integer,
  records      integer not null default 0,
  rejected     integer not null default 0,          -- registros descartados na validação
  latency_ms   integer,
  content_hash text,
  newest_ts    timestamptz,                         -- dado mais recente recebido (frescor real)
  error        text
);
create index source_runs_source_idx on source_runs (source_id, started_at desc);

create view source_health with (security_invoker = true) as
with last_run as (
  select distinct on (source_id) * from source_runs order by source_id, started_at desc
), last_ok as (
  select source_id, max(started_at) as last_ok_at, max(newest_ts) as newest_ts
  from source_runs where status in ('ok', 'sem_mudanca') group by source_id
)
select
  s.id as source_id, s.slug, s.provedor, s.enabled, s.interval_seconds,
  r.started_at as last_run_at, r.status as last_status, r.error as last_error, r.latency_ms,
  o.last_ok_at, o.newest_ts,
  case
    when not s.enabled then 'desativada'
    when o.last_ok_at is null then 'sem_dados'
    when o.last_ok_at < now() - make_interval(secs => s.interval_seconds * 3) then 'atrasada'
    else 'ok'
  end as saude
from data_sources s
left join last_run r on r.source_id = s.id
left join last_ok  o on o.source_id = s.id;

-- ---------------------------------------------------------------------------
-- Variáveis medidas
-- ---------------------------------------------------------------------------
create table variables (
  code       text primary key,
  unidade    text not null,
  descricao  text not null,
  janela_h   integer                     -- para acumulados: 1, 3, 6... ; nulo para leituras pontuais
);
insert into variables (code, unidade, descricao, janela_h) values
  ('chuva_mm',        'mm',   'Chuva no intervalo da leitura', null),
  ('chuva_acum_1h',   'mm',   'Chuva acumulada em 1 h',   1),
  ('chuva_acum_3h',   'mm',   'Chuva acumulada em 3 h',   3),
  ('chuva_acum_6h',   'mm',   'Chuva acumulada em 6 h',   6),
  ('chuva_acum_12h',  'mm',   'Chuva acumulada em 12 h',  12),
  ('chuva_acum_24h',  'mm',   'Chuva acumulada em 24 h',  24),
  ('chuva_acum_48h',  'mm',   'Chuva acumulada em 48 h',  48),
  ('chuva_acum_72h',  'mm',   'Chuva acumulada em 72 h',  72),
  ('chuva_acum_96h',  'mm',   'Chuva acumulada em 96 h',  96),
  ('nivel_cm',        'cm',   'Nível do rio',             null),
  ('vazao_m3s',       'm³/s', 'Vazão do rio',             null);

-- ---------------------------------------------------------------------------
-- Estações (identidade por provedor + código, para que fonte principal e reserva caiam na mesma)
-- ---------------------------------------------------------------------------
create table stations (
  id            uuid primary key default gen_random_uuid(),
  provedor      text not null,
  codigo        text not null,
  nome          text,
  tipo          text,
  ibge_code     char(7) references municipalities (ibge_code),
  geom          geometry(Point, 4326),
  geom_precisao text not null default 'desconhecida'
                check (geom_precisao in ('exata', 'centroide_municipio', 'desconhecida')),
  ativa         boolean not null default true,
  meta          jsonb not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (provedor, codigo)
);
create index stations_geom_idx on stations using gist (geom);
create index stations_mun_idx  on stations (ibge_code);
create trigger stations_updated_at before update on stations
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Observações brutas: particionadas por mês, retidas por 90 dias (ver retention_* abaixo)
-- ---------------------------------------------------------------------------
create table observations (
  station_id uuid not null references stations (id) on delete cascade,
  variavel   text not null references variables (code),
  ts         timestamptz not null,
  valor      double precision not null,
  source_id  uuid references data_sources (id) on delete set null,
  primary key (station_id, variavel, ts)
) partition by range (ts);
create index observations_ts_idx on observations (ts);

create table observations_default partition of observations default;

create or replace function ensure_observation_partitions(p_from date default (now() - interval '1 month')::date,
                                                         p_months_ahead int default 2)
returns int language plpgsql as $$
declare
  m date := date_trunc('month', p_from)::date;
  last_m date := (date_trunc('month', now()) + make_interval(months => p_months_ahead))::date;
  n int := 0;
  part text;
begin
  while m <= last_m loop
    part := format('observations_%s', to_char(m, 'YYYY_MM'));
    if to_regclass(part) is null then
      execute format('create table %I partition of observations for values from (%L) to (%L)',
                     part, m, (m + interval '1 month')::date);
      n := n + 1;
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  return n;
end $$;

select ensure_observation_partitions();

-- Agregado horário: permanente, base para histórico e modelos
create table obs_hourly (
  station_id uuid not null references stations (id) on delete cascade,
  variavel   text not null references variables (code),
  hora       timestamptz not null,
  soma       double precision,
  minimo     double precision,
  maximo     double precision,
  ultimo     double precision,
  n          integer not null,
  primary key (station_id, variavel, hora)
);
create index obs_hourly_hora_idx on obs_hourly (hora);

create or replace function rollup_hourly(p_from timestamptz, p_to timestamptz) returns int
language sql as $$
  with agg as (
    select station_id, variavel, date_trunc('hour', ts) as hora,
           sum(valor) as soma, min(valor) as minimo, max(valor) as maximo,
           (array_agg(valor order by ts desc))[1] as ultimo, count(*)::int as n
    from observations
    where ts >= p_from and ts < p_to
    group by 1, 2, 3
  ), ins as (
    insert into obs_hourly as h (station_id, variavel, hora, soma, minimo, maximo, ultimo, n)
    select * from agg
    on conflict (station_id, variavel, hora) do update
      set soma = excluded.soma, minimo = excluded.minimo, maximo = excluded.maximo,
          ultimo = excluded.ultimo, n = excluded.n
    returning 1
  )
  select count(*)::int from ins
$$;

-- Remove partições mensais inteiramente mais antigas que a retenção (instantâneo, sem DELETE)
create or replace function drop_old_observation_partitions(p_retain interval default interval '90 days')
returns setof text language plpgsql as $$
declare
  r record;
  cutoff date := date_trunc('month', now() - p_retain)::date;
begin
  for r in
    select c.relname from pg_inherits i
    join pg_class c on c.oid = i.inhrelid
    join pg_class p on p.oid = i.inhparent
    where p.relname = 'observations' and c.relname ~ '^observations_\d{4}_\d{2}$'
  loop
    if to_date(substring(r.relname from '\d{4}_\d{2}$'), 'YYYY_MM') < cutoff then
      execute format('drop table %I', r.relname);
      return next r.relname;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Avisos externos (INMET hoje; Defesa Civil estadual/CAP no futuro)
-- ---------------------------------------------------------------------------
create table external_alerts (
  id              uuid primary key default gen_random_uuid(),
  source_id       uuid references data_sources (id) on delete set null,
  provedor        text not null,
  codigo_externo  text not null,                 -- ex.: urn:oid:2.49.0.0.76.0.2026.28567.1
  evento          text,
  severidade      alert_level not null default 'atencao',
  inicio          timestamptz not null,
  fim             timestamptz,
  descricao       text,
  ibge_codes      char(7)[] not null default '{}',
  geom            geometry(MultiPolygon, 4326),
  raw             jsonb,
  received_at     timestamptz not null default now(),
  unique (provedor, codigo_externo)
);
create index external_alerts_geom_idx on external_alerts using gist (geom);
create index external_alerts_vig_idx  on external_alerts (inicio, fim);
create index external_alerts_mun_idx  on external_alerts using gin (ibge_codes);
