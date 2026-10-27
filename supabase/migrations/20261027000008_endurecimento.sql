-- Saracura · endurecimento de segurança (achados do Security Advisor do Supabase)
--
-- 1. Partições de observations ficavam expostas pela API sem RLS (consultar a partição
--    direto pulava a policy da tabela mãe). Agora toda partição tem RLS ligado e nenhuma
--    policy: só se lê pela tabela mãe; o worker (service_role) continua gravando.
-- 2. Funções com search_path mutável: fixado em public, extensions.
-- 3. is_member, has_role e audit_trigger (SECURITY DEFINER) saem do schema exposto pela API
--    para o schema "private". As policies apontam para a função, não para o nome, e seguem
--    funcionando sem alteração.

-- 1 · RLS nas partições existentes e nas futuras -----------------------------------------
do $$
declare r record;
begin
  for r in
    select c.relname from pg_inherits i
    join pg_class c on c.oid = i.inhrelid
    join pg_class p on p.oid = i.inhparent
    where p.relname = 'observations'
  loop
    execute format('alter table %I enable row level security', r.relname);
  end loop;
end $$;

create or replace function ensure_observation_partitions(p_from date default (now() - interval '1 month')::date,
                                                         p_months_ahead int default 2)
returns int language plpgsql set search_path = public, extensions as $$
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
      execute format('alter table %I enable row level security', part);
      n := n + 1;
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  return n;
end $$;

-- 2 · search_path fixo --------------------------------------------------------------------
alter function set_updated_at()                                     set search_path = public, extensions;
alter function norm_name(text)                                      set search_path = public, extensions;
alter function rollup_hourly(timestamptz, timestamptz)              set search_path = public, extensions;
alter function refresh_station_latest(timestamptz)                  set search_path = public, extensions;
alter function refresh_area_metrics(char, double precision)         set search_path = public, extensions;
alter function exposure_in(extensions.geometry)                     set search_path = public, extensions;
alter function exposure_of_area(uuid)                               set search_path = public, extensions;
alter function areas_hit_by_alert(uuid)                             set search_path = public, extensions;
alter function stations_near(extensions.geometry, double precision) set search_path = public, extensions;
alter function municipality_snapshot(char)                          set search_path = public, extensions;
alter function drop_old_observation_partitions(interval)            set search_path = public, extensions;

-- 3 · funções SECURITY DEFINER fora da API -------------------------------------------------
create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

alter function is_member(uuid)                  set schema private;
alter function has_role(uuid, member_role[])    set schema private;
alter function audit_trigger()                  set schema private;
