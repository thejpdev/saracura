-- Saracura · aplicar no Supabase SQL Editor (projeto saracura-br) de uma vez.
-- Contém as migrations 5 (funções), 6 (RLS) e 7 (retenção). Migrations 1 a 4 já foram aplicadas.
begin;

-- ===== migrations/20261027000005_funcoes.sql =====
-- Saracura · funções reutilizáveis
-- Usadas pelo worker (após cada coleta), pelo painel (RPC) e pelo copiloto IA (como ferramentas).
-- Todas são SECURITY INVOKER: respeitam o RLS de quem chama.

-- ---------------------------------------------------------------------------
-- Estado das estações
-- ---------------------------------------------------------------------------
create or replace function refresh_station_latest(p_since timestamptz default now() - interval '4 days')
returns int language plpgsql as $$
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
  return n;
end $$;

-- Chuva atual por estação. Usa o acumulado pronto da fonte (CEMADEN) quando existe e é recente;
-- senão soma as leituras brutas (ANA, INMET). Estação sem dado nas últimas 3 h não entra.
create or replace view station_rain_now with (security_invoker = true) as
with acc as (
  select station_id,
         max(valor) filter (where variavel = 'chuva_acum_1h')  as a1,
         max(valor) filter (where variavel = 'chuva_acum_24h') as a24,
         max(valor) filter (where variavel = 'chuva_acum_72h') as a72,
         max(valor) filter (where variavel = 'chuva_acum_96h') as a96,
         min(ts) as ts
  from station_latest
  where variavel like 'chuva_acum_%' and ts > now() - interval '3 hours'
  group by station_id
), raw as (
  select station_id,
         sum(valor) filter (where ts > now() - interval '1 hour')   as r1,
         sum(valor) filter (where ts > now() - interval '24 hours') as r24,
         sum(valor) filter (where ts > now() - interval '72 hours') as r72,
         sum(valor) as r96,
         max(ts) as ts
  from observations
  where variavel = 'chuva_mm' and ts > now() - interval '96 hours'
  group by station_id
  having max(ts) > now() - interval '3 hours'
)
select s.id as station_id, s.provedor, s.geom,
       coalesce(acc.a1,  raw.r1)  as chuva_1h,
       coalesce(acc.a24, raw.r24) as chuva_24h,
       coalesce(acc.a72, raw.r72) as chuva_72h,
       coalesce(acc.a96, raw.r96) as chuva_96h,
       coalesce(acc.ts,  raw.ts)  as ts
from stations s
left join acc on acc.station_id = s.id
left join raw on raw.station_id = s.id
where s.ativa and s.geom is not null
  and (acc.station_id is not null or raw.station_id is not null);

-- ---------------------------------------------------------------------------
-- Métricas por área de risco (IDW das estações num raio + avisos externos vigentes)
-- ---------------------------------------------------------------------------
create or replace function refresh_area_metrics(p_ibge char(7) default null, p_radius_km double precision default 10)
returns int language plpgsql as $$
declare n int;
begin
  with areas as (
    select id, ibge_code, geom from risk_areas
    where ativo and (p_ibge is null or ibge_code = p_ibge)
  ), near as (
    select a.id as area_id, r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h, r.ts,
           -- distância mínima de 100 m para estação dentro da área não dominar com peso infinito
           greatest(extensions.st_distance(a.geom::extensions.geography, r.geom::extensions.geography) / 1000.0, 0.1) as d
    from areas a
    join station_rain_now r
      on extensions.st_dwithin(a.geom, r.geom, p_radius_km / 80.0)               -- pré-filtro em graus (usa índice)
     and extensions.st_dwithin(a.geom::extensions.geography, r.geom::extensions.geography, p_radius_km * 1000)
  ), rain as (
    select area_id,
           sum(chuva_1h  / d ^ 2) / nullif(sum(case when chuva_1h  is not null then 1 / d ^ 2 end), 0) as chuva_1h,
           sum(chuva_24h / d ^ 2) / nullif(sum(case when chuva_24h is not null then 1 / d ^ 2 end), 0) as chuva_24h,
           sum(chuva_72h / d ^ 2) / nullif(sum(case when chuva_72h is not null then 1 / d ^ 2 end), 0) as chuva_72h,
           sum(chuva_96h / d ^ 2) / nullif(sum(case when chuva_96h is not null then 1 / d ^ 2 end), 0) as chuva_96h,
           count(*)::int as estacoes, min(ts) as mais_antigo
    from near group by area_id
  ), alerts as (
    select a.id as area_id, array_agg(e.id) as ids, max(e.severidade) as sev
    from areas a
    join external_alerts e
      on e.inicio <= now() and (e.fim is null or e.fim > now())
     and (extensions.st_intersects(e.geom, a.geom) or (e.geom is null and a.ibge_code = any (e.ibge_codes)))
    group by a.id
  ), up as (
    insert into area_metrics_now as m (risk_area_id, chuva_1h, chuva_24h, chuva_72h, chuva_96h,
                                       estacoes_usadas, dado_mais_antigo, alertas_externos,
                                       severidade_externa, atualizado_em)
    select a.id, r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h,
           coalesce(r.estacoes, 0), r.mais_antigo, coalesce(al.ids, '{}'),
           coalesce(al.sev, 'normal'), now()
    from areas a
    left join rain r   on r.area_id = a.id
    left join alerts al on al.area_id = a.id
    on conflict (risk_area_id) do update set
      chuva_1h = excluded.chuva_1h, chuva_24h = excluded.chuva_24h,
      chuva_72h = excluded.chuva_72h, chuva_96h = excluded.chuva_96h,
      estacoes_usadas = excluded.estacoes_usadas, dado_mais_antigo = excluded.dado_mais_antigo,
      alertas_externos = excluded.alertas_externos, severidade_externa = excluded.severidade_externa,
      atualizado_em = excluded.atualizado_em
    returning 1
  )
  select count(*) into n from up;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Exposição
-- ---------------------------------------------------------------------------
create or replace function exposure_in(p_geom geometry)
returns table (areas int, pessoas bigint, domicilios bigint, escolas int, saude int, abrigos int, outros int)
language sql stable as $$
  select
    (select count(*)::int        from risk_areas r where r.ativo and extensions.st_intersects(r.geom, p_geom)),
    (select coalesce(sum(r.pessoas), 0)    from risk_areas r where r.ativo and extensions.st_intersects(r.geom, p_geom)),
    (select coalesce(sum(r.domicilios), 0) from risk_areas r where r.ativo and extensions.st_intersects(r.geom, p_geom)),
    (select count(*)::int from exposed_assets x where x.tipo = 'escola' and extensions.st_intersects(x.geom, p_geom)),
    (select count(*)::int from exposed_assets x where x.tipo = 'saude'  and extensions.st_intersects(x.geom, p_geom)),
    (select count(*)::int from exposed_assets x where x.tipo = 'abrigo' and extensions.st_intersects(x.geom, p_geom)),
    (select count(*)::int from exposed_assets x where x.tipo not in ('escola', 'saude', 'abrigo')
                                                  and extensions.st_intersects(x.geom, p_geom))
$$;

create or replace function exposure_of_area(p_area_id uuid)
returns table (areas int, pessoas bigint, domicilios bigint, escolas int, saude int, abrigos int, outros int)
language sql stable as $$
  select e.* from risk_areas r, lateral exposure_in(r.geom) e where r.id = p_area_id
$$;

create or replace function areas_hit_by_alert(p_alert_id uuid)
returns setof risk_areas language sql stable as $$
  select r.* from risk_areas r
  join external_alerts e on e.id = p_alert_id
  where r.ativo
    and (extensions.st_intersects(r.geom, e.geom) or (e.geom is null and r.ibge_code = any (e.ibge_codes)))
$$;

create or replace function stations_near(p_geom geometry, p_km double precision default 10)
returns table (station_id uuid, provedor text, codigo text, nome text, distancia_km double precision)
language sql stable as $$
  select s.id, s.provedor, s.codigo, s.nome,
         extensions.st_distance(s.geom::extensions.geography, p_geom::extensions.geography) / 1000.0
  from stations s
  where s.ativa and s.geom is not null
    and extensions.st_dwithin(s.geom, p_geom, p_km / 80.0)
    and extensions.st_dwithin(s.geom::extensions.geography, p_geom::extensions.geography, p_km * 1000)
  order by 5
$$;

-- ---------------------------------------------------------------------------
-- Resumo de um município em um JSON (página pública, visão do gestor, contexto do copiloto)
-- ---------------------------------------------------------------------------
create or replace function municipality_snapshot(p_ibge char(7))
returns jsonb language sql stable as $$
  with m as (
    select * from municipalities where ibge_code = p_ibge
  ), a as (
    select r.*, mt.chuva_24h, mt.chuva_72h, mt.severidade_externa
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ibge_code = p_ibge and r.ativo
  ), av as (
    select * from external_alerts e
    where e.inicio <= now() and (e.fim is null or e.fim > now())
      and (p_ibge = any (e.ibge_codes)
           or extensions.st_intersects(e.geom, (select geom from m)))
  )
  select jsonb_build_object(
    'municipio', (select jsonb_build_object('ibge', ibge_code, 'nome', nome, 'uf', uf, 'slug', slug,
                                            'populacao', populacao_2022) from m),
    'areas', jsonb_build_object(
      'total',               (select count(*) from a),
      'por_grau',            (select coalesce(jsonb_object_agg(grau, n), '{}')
                              from (select grau, count(*) n from a group by grau) g),
      'pessoas',             (select coalesce(sum(pessoas), 0) from a),
      'setorizacao_recente', (select max(data_referencia) from a),
      'setorizacao_antiga',  (select min(data_referencia) from a)
    ),
    'chuva', jsonb_build_object(
      'max_24h', (select round(max(chuva_24h)::numeric, 1) from a),
      'max_72h', (select round(max(chuva_72h)::numeric, 1) from a)
    ),
    'avisos_ativos', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', id, 'provedor', provedor, 'evento', evento, 'severidade', severidade,
                         'inicio', inicio, 'fim', fim) order by severidade desc), '[]') from av),
    'sob_aviso', jsonb_build_object(
      'areas',   (select count(*) from a where severidade_externa <> 'normal'),
      'pessoas', (select coalesce(sum(pessoas), 0) from a where severidade_externa <> 'normal')
    ),
    'frescor', (select coalesce(jsonb_agg(jsonb_build_object('fonte', slug, 'provedor', provedor,
                                                            'dado_mais_recente', newest_ts, 'saude', saude)), '[]')
                from source_health where enabled),
    'gerado_em', now()
  )
$$;

-- ===== migrations/20261027000006_rls.sql =====
-- Saracura · Row Level Security
-- Regra geral:
--   * dado público (IBGE, SGB, estações, avisos, métricas) → leitura para todos, inclusive anônimos
--     (alimenta a página pública de cada município); escrita só pelo worker (service_role ignora RLS).
--   * dado de cliente (org_id) → leitura para membros; escrita conforme o papel.

-- Ativa RLS em todas as tabelas do schema public
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename not like 'observations_%'
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Dados públicos: leitura aberta
-- ---------------------------------------------------------------------------
create policy public_read on municipalities   for select using (true);
create policy public_read on variables        for select using (true);
create policy public_read on stations         for select using (true);
create policy public_read on station_latest   for select using (true);
create policy public_read on external_alerts  for select using (true);
create policy public_read on area_metrics_now for select using (true);

-- Observações brutas e agregadas: só usuários autenticados (volume grande, sem uso público)
create policy auth_read on observations for select to authenticated using (true);
create policy auth_read on obs_hourly   for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Território: base pública + dados próprios do cliente
-- ---------------------------------------------------------------------------
create policy read_public_or_member on risk_areas for select
  using (org_id is null or is_member(org_id));
create policy write_own on risk_areas for insert to authenticated
  with check (org_id is not null and origem = 'propria' and has_role(org_id, '{admin,coordenador}'));
create policy update_own on risk_areas for update to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'))
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy delete_own on risk_areas for delete to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'));

create policy read_public_or_member on exposed_assets for select
  using (org_id is null or is_member(org_id));
create policy write_own on exposed_assets for insert to authenticated
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy update_own on exposed_assets for update to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'))
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy delete_own on exposed_assets for delete to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'));

-- ---------------------------------------------------------------------------
-- Fontes: públicas visíveis para todos (frescor na página pública); privadas só para o dono
-- ---------------------------------------------------------------------------
create policy read_sources on data_sources for select
  using (owner_org_id is null or is_member(owner_org_id));
create policy write_own_sources on data_sources for insert to authenticated
  with check (owner_org_id is not null and has_role(owner_org_id, '{admin}'));
create policy update_own_sources on data_sources for update to authenticated
  using (owner_org_id is not null and has_role(owner_org_id, '{admin}'))
  with check (owner_org_id is not null and has_role(owner_org_id, '{admin}'));

create policy read_runs on source_runs for select
  using (exists (select 1 from data_sources s where s.id = source_id
                 and (s.owner_org_id is null or is_member(s.owner_org_id))));

-- ---------------------------------------------------------------------------
-- Organização
-- ---------------------------------------------------------------------------
create policy read_own_org on organizations for select to authenticated using (is_member(id));
create policy update_own_org on organizations for update to authenticated
  using (has_role(id, '{admin}')) with check (has_role(id, '{admin}'));

create policy read_own on org_municipalities for select to authenticated using (is_member(org_id));

create policy read_members on memberships for select to authenticated using (is_member(org_id));
create policy admin_members_ins on memberships for insert to authenticated with check (has_role(org_id, '{admin}'));
create policy admin_members_upd on memberships for update to authenticated
  using (has_role(org_id, '{admin}')) with check (has_role(org_id, '{admin}'));
create policy admin_members_del on memberships for delete to authenticated using (has_role(org_id, '{admin}'));

-- ---------------------------------------------------------------------------
-- Operação do cliente
-- ---------------------------------------------------------------------------
-- Leitura para membros; escrita para coordenação
do $$
declare t text;
begin
  foreach t in array array['rules', 'plan_checklists', 'contacts']
  loop
    execute format('create policy member_read on %I for select to authenticated using (is_member(org_id))', t);
    execute format('create policy coord_write on %I for all to authenticated
                    using (has_role(org_id, ''{admin,coordenador}''))
                    with check (has_role(org_id, ''{admin,coordenador}''))', t);
  end loop;
end $$;

create policy member_read on org_area_level for select to authenticated using (is_member(org_id));
create policy member_read on notifications  for select to authenticated using (is_member(org_id));

create policy member_read on incidents for select to authenticated using (is_member(org_id));
create policy coord_insert on incidents for insert to authenticated
  with check (has_role(org_id, '{admin,coordenador}'));
create policy coord_update on incidents for update to authenticated
  using (has_role(org_id, '{admin,coordenador}')) with check (has_role(org_id, '{admin,coordenador}'));

create policy member_read on incident_events for select to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));
create policy member_note on incident_events for insert to authenticated
  with check (tipo = 'nota' and autor = auth.uid()
              and exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));

-- Técnico de campo pode concluir ações; leitura para todos os membros
create policy member_read on incident_actions for select to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));
create policy field_update on incident_actions for update to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id
                 and has_role(i.org_id, '{admin,coordenador,tecnico}')))
  with check (exists (select 1 from incidents i where i.id = incident_id
                      and has_role(i.org_id, '{admin,coordenador,tecnico}')));

create policy admin_read on audit_log for select to authenticated using (has_role(org_id, '{admin}'));

-- ===== migrations/20261027000007_retencao.sql =====
-- Saracura · retenção das observações brutas
-- Separada das demais porque remove partições antigas: o Supabase pede confirmação ao aplicar.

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

commit;
