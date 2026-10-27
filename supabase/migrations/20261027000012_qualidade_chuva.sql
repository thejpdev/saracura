-- Saracura · checagem espacial da chuva
-- Uma estação defeituosa (ex.: 850 mm em 96 h com vizinhas secas) punha um município inteiro em alerta máximo.
-- Regra: estação com 24 h >= 100 mm ou 72 h >= 150 mm fica "em verificação" quando há pelo menos 2 vizinhas
-- com dado num raio de 20 km e a maior delas não chega a 25% do valor. Ela sai do cálculo dos setores e as
-- páginas mostram o valor como "em verificação".

create or replace view station_rain_checked with (security_invoker = true) as
with r as materialized (select * from station_rain_now)
select r.*,
       coalesce(
         (r.chuva_24h >= 100 and nb.n >= 2 and nb.mx24 < r.chuva_24h * 0.25)
         or (r.chuva_72h >= 150 and nb.n >= 2 and nb.mx72 < r.chuva_72h * 0.25), false) as suspeita
from r
left join lateral (
  -- só roda para os poucos candidatos; o filtro constante evita o produto cartesiano
  select count(*) as n, max(o.chuva_24h) as mx24, max(o.chuva_72h) as mx72
  from r o
  where (r.chuva_24h >= 100 or r.chuva_72h >= 150)
    and o.station_id <> r.station_id
    and st_dwithin(o.geom::geography, r.geom::geography, 20000)
) nb on true;

-- Leitura pública: valor suspeito vira nulo (não entra em máximos nem rankings), com a marca para a tela.
drop view if exists station_rain_public;
create view station_rain_public with (security_invoker = true) as
select s.id as station_id, s.provedor, s.codigo, s.nome, s.ibge_code, s.geom,
       case when r.suspeita then null else r.chuva_1h  end as chuva_1h,
       case when r.suspeita then null else r.chuva_24h end as chuva_24h,
       case when r.suspeita then null else r.chuva_72h end as chuva_72h,
       case when r.suspeita then null else r.chuva_96h end as chuva_96h,
       r.ts, r.suspeita
from stations s
join station_rain_checked r on r.station_id = s.id;

create or replace function refresh_area_metrics(p_ibge char(7) default null, p_radius_km double precision default 10)
returns int language plpgsql set search_path = public, extensions as $$
declare n int;
begin
  with st as materialized (
    select * from station_rain_checked where not suspeita
  ), near as (
    -- Parte das estações: para cada uma, o índice espacial acha os setores no raio.
    select a.id as area_id, st.chuva_1h, st.chuva_24h, st.chuva_72h, st.chuva_96h, st.ts,
           -- distância mínima de 100 m para estação dentro da área não dominar com peso infinito
           greatest(st_distance(a.geom::geography, st.geom::geography) / 1000.0, 0.1) as d
    from st
    join risk_areas a
      on a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
     and st_dwithin(a.geom, st.geom, p_radius_km / 80.0)                        -- pré-filtro em graus (índice)
     and st_dwithin(a.geom::geography, st.geom::geography, p_radius_km * 1000)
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
  ), up as (
    insert into area_metrics_now as m (risk_area_id, chuva_1h, chuva_24h, chuva_72h, chuva_96h,
                                       estacoes_usadas, dado_mais_antigo, alertas_externos,
                                       severidade_externa, nivel_chuva, nivel, atualizado_em)
    select a.id, r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h,
           coalesce(r.estacoes, 0), r.mais_antigo, coalesce(al.ids, '{}'),
           coalesce(al.sev, 'normal'),
           rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h),
           greatest(coalesce(al.sev, 'normal'), rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h)),
           now()
    from risk_areas a
    left join rain r   on r.area_id = a.id
    left join alerts al on al.area_id = a.id
    where a.ativo and (p_ibge is null or a.ibge_code = p_ibge)
    on conflict (risk_area_id) do update set
      chuva_1h = excluded.chuva_1h, chuva_24h = excluded.chuva_24h,
      chuva_72h = excluded.chuva_72h, chuva_96h = excluded.chuva_96h,
      estacoes_usadas = excluded.estacoes_usadas, dado_mais_antigo = excluded.dado_mais_antigo,
      alertas_externos = excluded.alertas_externos, severidade_externa = excluded.severidade_externa,
      nivel_chuva = excluded.nivel_chuva, nivel = excluded.nivel,
      atualizado_em = excluded.atualizado_em
    returning 1
  )
  select count(*) into n from up;
  return n;
end $$;

create or replace function municipality_stations(p_ibge char(7))
returns jsonb language sql stable set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'provedor', s.provedor, 'codigo', s.codigo, 'nome', s.nome,
           'chuva_1h', round(r.chuva_1h::numeric, 1), 'chuva_24h', round(r.chuva_24h::numeric, 1),
           'chuva_72h', round(r.chuva_72h::numeric, 1), 'chuva_96h', round(r.chuva_96h::numeric, 1),
           'medido_em', r.ts, 'suspeita', coalesce(r.suspeita, false),
           'nivel', rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h))
         order by r.chuva_24h desc nulls last, s.nome), '[]')
  from stations s
  left join station_rain_public r on r.station_id = s.id
  where s.ibge_code = p_ibge and s.ativa
$$;
