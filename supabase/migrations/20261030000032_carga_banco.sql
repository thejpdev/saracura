-- Saracura · banco sem esgotar a cota de leitura e escrita em disco
--
-- Em 29/10, com o worker no Cloud Run e o site aberto a robôs de busca, o Supabase avisou que a cota de disco
-- (Disk IO budget) estava acabando, o processador ficou em 95 % e quase todas as consultas do site caíram por
-- tempo esgotado. Medido em pg_stat_statements:
-- 1. refresh_area_metrics levava 24 s a cada 5 min e gravava ~66 MB em arquivo temporário por rodada (10 GB no
--    dia): recalculava a distância de cada um dos 17,8 mil setores a cada estação a até 10 km (~70 mil pares, em
--    geografia). Estação e setor não se mexem: a distância agora fica guardada (area_station_dist) e só é
--    recalculada quando a posição de uma estação ou o desenho de um setor muda.
-- 2. Cada consulta pública (município, setor, Brasil, estado, histórico de chuva) recalculava a chuva de todas
--    as ~4 mil estações (views station_rain_now e station_rain_checked) e, no histórico do setor, as distâncias.
--    A chuva por estação agora é calculada uma vez por rodada do worker e guardada (station_rain_atual); as views
--    continuam com o mesmo nome e as mesmas colunas, lendo dessa tabela.
-- 3. Gravações que não mudavam nada: a cada rodada as 17,8 mil linhas de area_metrics_now, as horas recentes de
--    obs_hourly e os dias de obs_daily eram regravados mesmo iguais. Agora só grava a linha que mudou.
--    (atualizado_em de area_metrics_now passa a ser a hora da última mudança do setor; nenhuma tela o usa.)

-- ---------------------------------------------------------------------------
-- 1. Distância de cada setor a cada estação a até 10 km, calculada uma vez
-- ---------------------------------------------------------------------------
create table if not exists area_station_dist (
  risk_area_id uuid not null references risk_areas(id) on delete cascade,
  station_id   uuid not null references stations(id) on delete cascade,
  d_km         double precision not null,
  primary key (risk_area_id, station_id)
);
create index if not exists area_station_dist_station_idx on area_station_dist (station_id);
-- só as funções do banco leem: fora da API
alter table area_station_dist enable row level security;
revoke all on area_station_dist from anon, authenticated;

-- Pares de um setor ou de uma estação (a mesma conta que refresh_area_metrics fazia a cada rodada)
create or replace function private.calcular_dist_setor(p_area uuid) returns void
language sql set search_path = public, extensions as $$
  delete from area_station_dist where risk_area_id = p_area;
  insert into area_station_dist (risk_area_id, station_id, d_km)
  select a.id, s.id, st_distance(a.geom::geography, s.geom::geography) / 1000.0
  from risk_areas a
  join stations s on s.geom is not null
   and st_dwithin(a.geom, s.geom, 10 / 80.0)                      -- pré-filtro em graus (índice)
   and st_dwithin(a.geom::geography, s.geom::geography, 10000)
  where a.id = p_area and a.geom is not null;
$$;

create or replace function private.calcular_dist_estacao(p_station uuid) returns void
language sql set search_path = public, extensions as $$
  delete from area_station_dist where station_id = p_station;
  insert into area_station_dist (risk_area_id, station_id, d_km)
  select a.id, s.id, st_distance(a.geom::geography, s.geom::geography) / 1000.0
  from stations s
  join risk_areas a on a.geom is not null
   and st_dwithin(a.geom, s.geom, 10 / 80.0)
   and st_dwithin(a.geom::geography, s.geom::geography, 10000)
  where s.id = p_station and s.geom is not null;
$$;

create or replace function private.dist_setor_trigger() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  perform private.calcular_dist_setor(new.id);
  return null;
end $$;

create or replace function private.dist_estacao_trigger() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  perform private.calcular_dist_estacao(new.id);
  return null;
end $$;

revoke execute on function private.calcular_dist_setor(uuid), private.calcular_dist_estacao(uuid),
  private.dist_setor_trigger(), private.dist_estacao_trigger() from public, anon, authenticated;

-- Só quando a posição muda: o upsert do worker regrava geom igual a cada rodada e não dispara nada
drop trigger if exists dist_setor_ins on risk_areas;
create trigger dist_setor_ins after insert on risk_areas
  for each row execute function private.dist_setor_trigger();
drop trigger if exists dist_setor_upd on risk_areas;
create trigger dist_setor_upd after update of geom on risk_areas
  for each row when (old.geom is distinct from new.geom) execute function private.dist_setor_trigger();
drop trigger if exists dist_estacao_ins on stations;
create trigger dist_estacao_ins after insert on stations
  for each row execute function private.dist_estacao_trigger();
drop trigger if exists dist_estacao_upd on stations;
create trigger dist_estacao_upd after update of geom on stations
  for each row when (old.geom is distinct from new.geom) execute function private.dist_estacao_trigger();

-- Carga inicial: a conta pesada uma única vez (estação a estação, pelo índice espacial dos setores)
insert into area_station_dist (risk_area_id, station_id, d_km)
select a.id, s.id, st_distance(a.geom::geography, s.geom::geography) / 1000.0
from stations s
join risk_areas a on a.geom is not null
 and st_dwithin(a.geom, s.geom, 10 / 80.0)
 and st_dwithin(a.geom::geography, s.geom::geography, 10000)
where s.geom is not null
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Chuva por estação calculada uma vez por rodada
-- ---------------------------------------------------------------------------
-- O cálculo (as views de antes, sem mudança) vai para o schema privado; as views públicas leem a tabela.
do $$
begin
  if to_regclass('public.station_rain_checked') is not null
     and to_regclass('private.chuva_estacao_checada') is null then
    alter view public.station_rain_now set schema private;
    alter view public.station_rain_checked set schema private;
    alter view private.station_rain_now rename to chuva_estacao_calculo;
    alter view private.station_rain_checked rename to chuva_estacao_checada;
  end if;
end $$;
revoke all on private.chuva_estacao_calculo, private.chuva_estacao_checada from anon, authenticated;

create table if not exists station_rain_atual as select * from private.chuva_estacao_checada with no data;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'station_rain_atual'::regclass and contype = 'p') then
    alter table station_rain_atual add primary key (station_id);
    alter table station_rain_atual
      add constraint station_rain_atual_station_fk foreign key (station_id) references stations(id) on delete cascade;
  end if;
end $$;
create index if not exists station_rain_atual_ibge_idx on station_rain_atual (ibge_code);
create index if not exists station_rain_atual_geom_idx on station_rain_atual using gist (geom);
-- leitura pública como a das estações; escrita só pelo worker
alter table station_rain_atual enable row level security;
drop policy if exists read_station_rain_atual on station_rain_atual;
create policy read_station_rain_atual on station_rain_atual for select using (true);
revoke all on station_rain_atual from anon, authenticated;
grant select on station_rain_atual to anon, authenticated;

create or replace function private.atualizar_chuva_atual() returns int
language plpgsql set search_path = public, extensions as $$
declare n int;
begin
  with c as materialized (
    select * from private.chuva_estacao_checada
  ), sai as (
    -- estação sem leitura recente sai (linhas diferentes das do insert abaixo)
    delete from station_rain_atual a where not exists (select 1 from c where c.station_id = a.station_id)
  )
  insert into station_rain_atual as a select * from c
  on conflict (station_id) do update set
    provedor = excluded.provedor, geom = excluded.geom,
    chuva_1h = excluded.chuva_1h, chuva_24h = excluded.chuva_24h,
    chuva_72h = excluded.chuva_72h, chuva_96h = excluded.chuva_96h,
    ts = excluded.ts, suspeita = excluded.suspeita,
    codigo = excluded.codigo, nome = excluded.nome, ibge_code = excluded.ibge_code
  where (a.provedor, a.geom, a.chuva_1h, a.chuva_24h, a.chuva_72h, a.chuva_96h, a.ts, a.suspeita,
         a.codigo, a.nome, a.ibge_code)
        is distinct from
        (excluded.provedor, excluded.geom, excluded.chuva_1h, excluded.chuva_24h, excluded.chuva_72h,
         excluded.chuva_96h, excluded.ts, excluded.suspeita, excluded.codigo, excluded.nome, excluded.ibge_code);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function private.atualizar_chuva_atual() from public, anon, authenticated;

-- Mesmos nomes e colunas de antes. Toda linha calculada tem leitura de até 3 h; o filtro mantém isso entre
-- uma rodada e outra (estação que parou de mandar sai da tela como antes, mesmo se o worker parar).
create or replace view station_rain_now with (security_invoker = true) as
select station_id, provedor, geom, chuva_1h, chuva_24h, chuva_72h, chuva_96h, ts, codigo, nome, ibge_code
from station_rain_atual
where ts > now() - interval '3 hours';

create or replace view station_rain_checked with (security_invoker = true) as
select station_id, provedor, geom, chuva_1h, chuva_24h, chuva_72h, chuva_96h, ts, suspeita, codigo, nome, ibge_code
from station_rain_atual
where ts > now() - interval '3 hours';

create or replace view station_rain_public with (security_invoker = true) as
select r.station_id, r.provedor, r.codigo, r.nome, r.ibge_code, r.geom,
       case when r.suspeita then null else r.chuva_1h  end as chuva_1h,
       case when r.suspeita then null else r.chuva_24h end as chuva_24h,
       case when r.suspeita then null else r.chuva_72h end as chuva_72h,
       case when r.suspeita then null else r.chuva_96h end as chuva_96h,
       r.ts, r.suspeita
from station_rain_checked r;

revoke all on station_rain_now, station_rain_checked, station_rain_public from anon, authenticated;
grant select on station_rain_now, station_rain_checked, station_rain_public to anon, authenticated;

-- O worker já chama esta função no começo de cada rodada: ela passa a guardar a chuva por estação também
create or replace function refresh_station_latest(p_since timestamptz default now() - interval '4 days')
returns int language plpgsql set search_path = public, extensions as $$
declare n int;
begin
  insert into station_latest as sl (station_id, variavel, ts, valor)
  select distinct on (station_id, variavel) station_id, variavel, ts, valor
  from observations
  where ts >= p_since
  order by station_id, variavel, ts desc
  on conflict (station_id, variavel) do update
    set ts = excluded.ts, valor = excluded.valor
    where excluded.ts > sl.ts;
  get diagnostics n = row_count;

  delete from station_latest where ts < now() - interval '4 days';
  perform private.atualizar_chuva_atual();
  return n;
end $$;

select private.atualizar_chuva_atual();

-- ---------------------------------------------------------------------------
-- 3. Nível dos setores com as distâncias guardadas, gravando só o que mudou
-- ---------------------------------------------------------------------------
create or replace function refresh_area_metrics(p_ibge char(7) default null, p_radius_km double precision default 10)
returns int language plpgsql set search_path = public, extensions as $$
declare n int;
begin
  -- area_station_dist guarda os pares a até 10 km; raio maior que isso não acha estação a mais
  with st as materialized (
    select * from station_rain_checked where not suspeita
  ), near as (
    select d.risk_area_id as area_id, st.chuva_1h, st.chuva_24h, st.chuva_72h, st.chuva_96h, st.ts,
           -- distância mínima de 100 m para estação dentro da área não dominar com peso infinito
           greatest(d.d_km, 0.1) as d
    from st
    join area_station_dist d on d.station_id = st.station_id and d.d_km <= p_radius_km
    join risk_areas a on a.id = d.risk_area_id and a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
  ), rain as (
    select area_id,
           sum(chuva_1h  / d ^ 2) / nullif(sum(case when chuva_1h  is not null then 1 / d ^ 2 end), 0) as chuva_1h,
           sum(chuva_24h / d ^ 2) / nullif(sum(case when chuva_24h is not null then 1 / d ^ 2 end), 0) as chuva_24h,
           sum(chuva_72h / d ^ 2) / nullif(sum(case when chuva_72h is not null then 1 / d ^ 2 end), 0) as chuva_72h,
           sum(chuva_96h / d ^ 2) / nullif(sum(case when chuva_96h is not null then 1 / d ^ 2 end), 0) as chuva_96h,
           count(*)::int as estacoes, min(ts) as mais_antigo
    from near group by area_id
  ), ev as materialized (
    select id, severidade, geom, ibge_codes from external_alerts
    where inicio <= now() and (fim is null or fim > now())
  ), hits as (
    -- Separado em dois ramos: com "or" o planejador não usa nenhum dos dois índices.
    select a.id as area_id, ev.id as alert_id, ev.severidade
    from ev join risk_areas a
      on a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
     and ev.geom is not null and st_intersects(ev.geom, a.geom)
    union
    select a.id, ev.id, ev.severidade
    from ev join risk_areas a
      on a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
     and ev.geom is null and a.ibge_code = any (ev.ibge_codes)
  ), alerts as (
    select area_id, array_agg(alert_id) as ids, max(severidade) as sev from hits group by area_id
  ), src as (
    select a.id as risk_area_id, r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h,
           coalesce(r.estacoes, 0) as estacoes_usadas, r.mais_antigo as dado_mais_antigo,
           coalesce(al.ids, '{}') as alertas_externos, coalesce(al.sev, 'normal') as severidade_externa,
           rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h) as nivel_chuva,
           greatest(coalesce(al.sev, 'normal'), rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h)) as nivel
    from risk_areas a
    left join rain r   on r.area_id = a.id
    left join alerts al on al.area_id = a.id
    where a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
  ), up as (
    insert into area_metrics_now as m (risk_area_id, chuva_1h, chuva_24h, chuva_72h, chuva_96h,
                                       estacoes_usadas, dado_mais_antigo, alertas_externos,
                                       severidade_externa, nivel_chuva, nivel, atualizado_em)
    select src.*, now() from src
    on conflict (risk_area_id) do update set
      chuva_1h = excluded.chuva_1h, chuva_24h = excluded.chuva_24h,
      chuva_72h = excluded.chuva_72h, chuva_96h = excluded.chuva_96h,
      estacoes_usadas = excluded.estacoes_usadas, dado_mais_antigo = excluded.dado_mais_antigo,
      alertas_externos = excluded.alertas_externos, severidade_externa = excluded.severidade_externa,
      nivel_chuva = excluded.nivel_chuva, nivel = excluded.nivel,
      atualizado_em = excluded.atualizado_em
    -- setor sem mudança não é regravado (era a maior parte da escrita em disco)
    where (m.chuva_1h, m.chuva_24h, m.chuva_72h, m.chuva_96h, m.estacoes_usadas, m.dado_mais_antigo,
           m.alertas_externos, m.severidade_externa, m.nivel_chuva, m.nivel)
          is distinct from
          (excluded.chuva_1h, excluded.chuva_24h, excluded.chuva_72h, excluded.chuva_96h, excluded.estacoes_usadas,
           excluded.dado_mais_antigo, excluded.alertas_externos, excluded.severidade_externa,
           excluded.nivel_chuva, excluded.nivel)
  )
  -- quantos setores foram avaliados (gravados ou não)
  select count(*) into n from src;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Histórico por hora e por dia: regrava só a hora ou o dia que mudou
-- ---------------------------------------------------------------------------
create or replace function rollup_hourly(p_from timestamptz, p_to timestamptz) returns int
language sql as $$
  with base as (
    select station_id, variavel, date_trunc('hour', ts) as hora, ts, valor
    from observations
    where ts >= p_from and ts < p_to
  ), agg as (
    select station_id, variavel, hora,
           sum(valor) as soma, min(valor) as minimo, max(valor) as maximo,
           (array_agg(valor order by ts desc))[1] as ultimo, count(*)::int as n
    from base
    where variavel not like 'chuva_acum_%' or variavel = 'chuva_acum_1h'
    group by 1, 2, 3
    union all
    -- o CEMADEN manda a janela de 1 h vazia quando não choveu na hora: outra janela sem a de 1 h é 0 mm
    select station_id, 'chuva_acum_1h', hora, 0, 0, 0, 0, 0
    from base
    where variavel like 'chuva_acum_%'
    group by station_id, hora
    having not bool_or(variavel = 'chuva_acum_1h')
  ), ins as (
    insert into obs_hourly as h (station_id, variavel, hora, soma, minimo, maximo, ultimo, n)
    select * from agg
    on conflict (station_id, variavel, hora) do update
      set soma = excluded.soma, minimo = excluded.minimo, maximo = excluded.maximo,
          ultimo = excluded.ultimo, n = excluded.n
      where (h.soma, h.minimo, h.maximo, h.ultimo, h.n)
            is distinct from (excluded.soma, excluded.minimo, excluded.maximo, excluded.ultimo, excluded.n)
    returning 1
  )
  select count(*)::int from ins
$$;

create or replace function rollup_daily(p_de date, p_ate date) returns int
language sql as $$
  with h as (
    select h.station_id, h.hora,
           coalesce(max(h.soma) filter (where h.variavel = 'chuva_mm'),
                    max(h.ultimo) filter (where h.variavel = 'chuva_acum_1h'),
                    case when bool_or(h.variavel like 'chuva_acum_%') then 0 end) as mm
    from obs_hourly h
    where (h.variavel = 'chuva_mm' or h.variavel like 'chuva_acum_%')
      and h.hora >= p_de::timestamp at time zone 'America/Sao_Paulo'
      and h.hora < (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo'
    group by h.station_id, h.hora
  ), d as (
    select station_id, (hora at time zone 'America/Sao_Paulo')::date as dia, sum(mm) as mm, count(*)::smallint as horas
    from h where mm is not null
    group by 1, 2
  ), ins as (
    insert into obs_daily as o (station_id, dia, mm, horas)
    select * from d
    on conflict (station_id, dia) do update set mm = excluded.mm, horas = excluded.horas
      where (o.mm, o.horas) is distinct from (excluded.mm, excluded.horas)
    returning 1
  )
  select count(*)::int from ins
$$;
revoke execute on function rollup_daily(date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Histórico de chuva do setor com as distâncias guardadas
-- ---------------------------------------------------------------------------
create or replace function rain_history(p_ibge char(7) default null, p_area uuid default null,
                                        p_de timestamptz default null, p_ate timestamptz default null,
                                        p_resolucao text default 'hora')
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_ate timestamptz := date_trunc('hour', coalesce(p_ate, now())) + interval '1 hour';
  v_de  timestamptz;
  v_dia boolean := p_resolucao = 'dia';
  v_sus uuid[];
  v_ids uuid[];
  v_pesos double precision[];
  v_est jsonb;
  v_n int;
begin
  if (p_ibge is null) = (p_area is null) then
    raise exception 'Informe o município ou o setor.';
  end if;
  v_de := greatest(date_trunc('hour', coalesce(p_de, v_ate - interval '72 hours')), v_ate - interval '31 days');
  -- a chuva por hora fica 8 dias: período que começa antes disso sai por dia
  if v_de < now() - interval '7 days' then
    v_dia := true;
  end if;
  if v_dia then
    v_de := (date_trunc('day', v_de at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo';
  end if;
  select coalesce(array_agg(c.station_id), '{}') into v_sus from station_rain_checked c where c.suspeita;

  if p_area is not null then
    -- mesmas estações e pesos do cálculo do nível (refresh_area_metrics)
    with st as (
      select s.id, s.nome, s.provedor, d.d_km as d
      from area_station_dist d
      join stations s on s.id = d.station_id and s.ativa and s.geom is not null
      where d.risk_area_id = p_area and s.id <> all (v_sus)
    ), w as (
      select st.*, 1 / greatest(st.d, 0.1) ^ 2 as w from st
    )
    select coalesce(array_agg(w.id order by w.d), '{}'), coalesce(array_agg(w.w order by w.d), '{}'), count(*),
           coalesce(jsonb_agg(jsonb_build_object(
             'nome', w.nome, 'provedor', w.provedor, 'distancia_km', round(w.d::numeric, 1),
             'peso', round((100 * w.w / nullif((select sum(x.w) from w x), 0))::numeric),
             'horas', private.rain_points(array[w.id], array[1::double precision],
                                          greatest(v_de, v_ate - interval '24 hours'), v_ate, false))
           order by w.d), '[]')
    into v_ids, v_pesos, v_n, v_est
    from w;

    return jsonb_build_object('base', 'setor', 'de', v_de, 'ate', v_ate,
                              'resolucao', case when v_dia then 'dia' else 'hora' end,
                              'estacoes_usadas', v_n, 'estacoes', v_est,
                              'pontos', private.rain_points(v_ids, v_pesos, v_de, v_ate, v_dia));
  end if;

  -- Município: a estação com mais chuva no período
  select coalesce(array_agg(s.id), '{}'), count(*) into v_ids, v_n
  from stations s
  where s.ibge_code = p_ibge and s.ativa and s.id <> all (v_sus);

  select jsonb_build_object('id', s.id, 'nome', s.nome, 'codigo', s.codigo, 'provedor', s.provedor), array[s.id]
  into v_est, v_ids
  from (
    select u.id,
           case when v_dia then
             (select sum(o.mm) from obs_daily o
              where o.station_id = u.id
                and o.dia between (v_de at time zone 'America/Sao_Paulo')::date
                              and ((v_ate - interval '1 second') at time zone 'America/Sao_Paulo')::date)
           else
             (select sum(r.mm) from private.rain_hourly(array[u.id], array[1::double precision], v_de, v_ate) r)
           end as mm
    from unnest(v_ids) u(id)
  ) t
  join stations s on s.id = t.id
  where t.mm is not null
  order by t.mm desc, s.nome
  limit 1;

  return jsonb_build_object('base', 'estacao', 'de', v_de, 'ate', v_ate,
                            'resolucao', case when v_dia then 'dia' else 'hora' end,
                            'estacoes_municipio', v_n, 'estacao', v_est,
                            'pontos', case when v_est is null then '[]'::jsonb
                                           else private.rain_points(v_ids, array[1::double precision], v_de, v_ate, v_dia) end);
end $$;
