-- Saracura · painel público: estado atual rápido, nível por chuva de referência e resumos das páginas
--
-- 1. refresh_area_metrics reescrita: a versão anterior cruzava 17.807 setores × 2.400 estações sem índice
--    e passava de 60 s; agora parte das estações (poucas) e usa o índice espacial dos setores (~4 s no país).
-- 2. Nível por chuva: limiares de referência públicos (1 h, 24 h, 72 h). O nível de cada setor é o maior entre
--    o aviso oficial vigente e a chuva medida. Cada cliente terá os próprios limiares (rules) no plano pago.
-- 3. Frescor: aviso do INMET traz início futuro; "dado mais recente" nunca passa da hora da coleta.
-- 4. RPCs das páginas públicas: Brasil agora, busca, município, estações, setor.

-- ---------------------------------------------------------------------------
-- 2 · Nível por chuva
-- ---------------------------------------------------------------------------
alter table area_metrics_now
  add column if not exists nivel_chuva alert_level not null default 'normal',
  add column if not exists nivel       alert_level not null default 'normal';

-- Limiares de referência (mm). Mesmos valores em packages/core/src/levels.ts (RAIN_THRESHOLDS).
create or replace function rain_level(c1 double precision, c24 double precision, c72 double precision)
returns alert_level language sql immutable set search_path = public, extensions as $$
  select case
    when coalesce(c1, 0) >= 60 or coalesce(c24, 0) >= 120 or coalesce(c72, 0) >= 180 then 'alerta_maximo'
    when coalesce(c1, 0) >= 40 or coalesce(c24, 0) >= 80  or coalesce(c72, 0) >= 120 then 'alerta'
    when coalesce(c1, 0) >= 20 or coalesce(c24, 0) >= 40  or coalesce(c72, 0) >= 80  then 'atencao'
    else 'normal'
  end::alert_level
$$;

-- ---------------------------------------------------------------------------
-- 1 · Métricas por setor (IDW das estações num raio + avisos vigentes)
-- ---------------------------------------------------------------------------
create or replace function refresh_area_metrics(p_ibge char(7) default null, p_radius_km double precision default 10)
returns int language plpgsql set search_path = public, extensions as $$
declare n int;
begin
  with st as materialized (
    select * from station_rain_now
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

-- ---------------------------------------------------------------------------
-- 3 · Frescor
-- ---------------------------------------------------------------------------
update source_runs set newest_ts = coalesce(finished_at, started_at)
where newest_ts > coalesce(finished_at, started_at);

-- ---------------------------------------------------------------------------
-- 4 · Leituras das páginas públicas
-- ---------------------------------------------------------------------------

-- Chuva atual por estação com nome e município: base das listas de estações.
create or replace view station_rain_public with (security_invoker = true) as
select s.id as station_id, s.provedor, s.codigo, s.nome, s.ibge_code, s.geom,
       r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h, r.ts
from stations s
join station_rain_now r on r.station_id = s.id;

-- Resumo de um município (página pública, visão do gestor, contexto do copiloto).
-- Mantém as chaves da versão anterior e acrescenta população, tipologias, nível e chuva das estações.
create or replace function municipality_snapshot(p_ibge char(7))
returns jsonb language sql stable set search_path = public, extensions as $$
  with m as (
    select * from municipalities where ibge_code = p_ibge
  ), a as (
    select r.*, mt.chuva_1h, mt.chuva_24h, mt.chuva_72h, mt.severidade_externa,
           coalesce(mt.nivel, 'normal') as nivel
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ibge_code = p_ibge and r.ativo
  ), av as (
    select * from external_alerts e
    where e.inicio <= now() and (e.fim is null or e.fim > now())
      and (p_ibge = any (e.ibge_codes)
           or st_intersects(e.geom, (select geom from m)))
  ), est as (
    select * from station_rain_public where ibge_code = p_ibge
  )
  select jsonb_build_object(
    'municipio', (select jsonb_build_object('ibge', ibge_code, 'nome', nome, 'uf', uf, 'slug', slug,
                                            'populacao', populacao_2022) from m),
    'nivel', greatest(
               (select coalesce(max(nivel), 'normal') from a),
               (select coalesce(max(severidade), 'normal') from av),
               (select coalesce(max(rain_level(chuva_1h, chuva_24h, chuva_72h)), 'normal') from est)),
    'areas', jsonb_build_object(
      'total',               (select count(*) from a),
      'por_grau',            (select coalesce(jsonb_object_agg(grau, n), '{}')
                              from (select grau, count(*) n from a group by grau) g),
      'por_tipologia',       (select coalesce(jsonb_agg(jsonb_build_object('tipologia', t, 'areas', n, 'pessoas', p)
                                                        order by p desc nulls last), '[]')
                              from (select coalesce(tipologia, 'Não informada') t, count(*) n,
                                           coalesce(sum(pessoas), 0) p from a group by 1) g),
      'por_nivel',           (select coalesce(jsonb_object_agg(nivel, n), '{}')
                              from (select nivel, count(*) n from a group by nivel) g),
      'pessoas',             (select coalesce(sum(pessoas), 0) from a),
      'domicilios',          (select coalesce(sum(domicilios), 0) from a),
      'setorizacao_recente', (select max(data_referencia) from a),
      'setorizacao_antiga',  (select min(data_referencia) from a)
    ),
    'chuva', jsonb_build_object(
      'max_1h',   (select round(max(chuva_1h)::numeric, 1) from est),
      'max_24h',  (select round(max(chuva_24h)::numeric, 1) from est),
      'max_72h',  (select round(max(chuva_72h)::numeric, 1) from est),
      'estacoes', (select count(*) from est),
      'estacoes_cadastradas', (select count(*) from stations where ibge_code = p_ibge and ativa),
      'medido_em', (select max(ts) from est)
    ),
    'avisos_ativos', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', id, 'provedor', provedor, 'evento', evento, 'severidade', severidade,
                         'inicio', inicio, 'fim', fim) order by severidade desc), '[]') from av),
    'sob_aviso', jsonb_build_object(
      'areas',   (select count(*) from a where severidade_externa <> 'normal'),
      'pessoas', (select coalesce(sum(pessoas), 0) from a where severidade_externa <> 'normal')
    ),
    'em_nivel', jsonb_build_object(
      'areas',   (select count(*) from a where nivel <> 'normal'),
      'pessoas', (select coalesce(sum(pessoas), 0) from a where nivel <> 'normal')
    ),
    'frescor', (select coalesce(jsonb_agg(jsonb_build_object('fonte', slug, 'provedor', provedor,
                                                            'dado_mais_recente', newest_ts, 'saude', saude)), '[]')
                from source_health where enabled),
    'gerado_em', now()
  )
$$;

-- Estações de um município com a chuva atual, mais chuvosa primeiro.
create or replace function municipality_stations(p_ibge char(7))
returns jsonb language sql stable set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'provedor', s.provedor, 'codigo', s.codigo, 'nome', s.nome,
           'chuva_1h', round(r.chuva_1h::numeric, 1), 'chuva_24h', round(r.chuva_24h::numeric, 1),
           'chuva_72h', round(r.chuva_72h::numeric, 1), 'chuva_96h', round(r.chuva_96h::numeric, 1),
           'medido_em', r.ts, 'nivel', rain_level(r.chuva_1h, r.chuva_24h, r.chuva_72h))
         order by r.chuva_24h desc nulls last, s.nome), '[]')
  from stations s
  left join station_rain_now r on r.station_id = s.id
  where s.ibge_code = p_ibge and s.ativa
$$;

-- Busca por nome, sem acento e sem diferenciar maiúsculas. Municípios com setor mapeado primeiro.
create or replace function search_municipalities(p_q text, p_limit int default 8)
returns jsonb language sql stable set search_path = public, extensions as $$
  with q as (select norm_name(trim(p_q)) as q),
  hits as (
    select m.ibge_code, m.nome, m.uf, m.slug, m.populacao_2022,
           exists (select 1 from risk_areas r where r.ibge_code = m.ibge_code and r.ativo) as tem_setor,
           norm_name(m.nome) like (select q from q) || '%' as prefixo
    from municipalities m
    where length((select q from q)) >= 2
      and norm_name(m.nome) like '%' || (select q from q) || '%'
  )
  select coalesce(jsonb_agg(jsonb_build_object('ibge', ibge_code, 'nome', nome, 'uf', uf, 'slug', slug,
                                               'populacao', populacao_2022, 'tem_setor', tem_setor)
                            order by prefixo desc, tem_setor desc, populacao_2022 desc nulls last, nome), '[]')
  from (select * from hits order by prefixo desc, tem_setor desc, populacao_2022 desc nulls last, nome
        limit greatest(1, least(p_limit, 20))) h
$$;

-- Brasil agora: números nacionais, avisos vigentes, ranking e pontos para o mapa.
create or replace function national_overview()
returns jsonb language sql stable set search_path = public, extensions as $$
  with av as (
    select * from external_alerts where inicio <= now() and (fim is null or fim > now())
  ), am as (
    select r.ibge_code, r.pessoas, coalesce(mt.nivel, 'normal') as nivel, mt.chuva_24h, mt.chuva_72h
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo
  ), por_mun as (
    select ibge_code,
           max(nivel) as nivel,
           count(*) as setores,
           count(*) filter (where nivel <> 'normal') as setores_em_nivel,
           coalesce(sum(pessoas), 0) as pessoas,
           coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas_em_nivel,
           max(chuva_72h) as chuva_72h
    from am group by ibge_code
  ), chuva_mun as (
    select ibge_code, max(chuva_1h) as chuva_1h, max(chuva_24h) as chuva_24h, max(chuva_72h) as chuva_72h,
           count(*) as estacoes
    from station_rain_public where ibge_code is not null group by ibge_code
  )
  select jsonb_build_object(
    'totais', jsonb_build_object(
      'municipios',             (select count(*) from municipalities),
      'municipios_com_setor',   (select count(*) from por_mun),
      'setores',                (select coalesce(sum(setores), 0) from por_mun),
      'pessoas_em_setores',     (select coalesce(sum(pessoas), 0) from por_mun),
      'setores_em_nivel',       (select coalesce(sum(setores_em_nivel), 0) from por_mun),
      'pessoas_em_nivel',       (select coalesce(sum(pessoas_em_nivel), 0) from por_mun),
      'municipios_em_nivel',    (select count(*) from por_mun where nivel <> 'normal'),
      'avisos_vigentes',        (select count(*) from av),
      'municipios_sob_aviso',   (select count(distinct c) from av, unnest(av.ibge_codes) c),
      'estacoes_com_dado',      (select coalesce(sum(estacoes), 0) from chuva_mun)
    ),
    'avisos', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', id, 'provedor', provedor, 'evento', evento, 'severidade', severidade,
                  'inicio', inicio, 'fim', fim, 'municipios', cardinality(ibge_codes))
                order by severidade desc, cardinality(ibge_codes) desc), '[]') from av),
    'ranking', (select coalesce(jsonb_agg(r.x order by r.ord), '[]') from (
                  select row_number() over (order by p.nivel desc, p.pessoas_em_nivel desc, p.chuva_72h desc nulls last) as ord,
                         jsonb_build_object('ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf, 'slug', m.slug,
                                            'nivel', p.nivel, 'setores_em_nivel', p.setores_em_nivel,
                                            'pessoas_em_nivel', p.pessoas_em_nivel,
                                            'chuva_72h', round(c.chuva_72h::numeric, 1)) as x
                  from por_mun p join municipalities m using (ibge_code)
                  left join chuva_mun c using (ibge_code)
                  where p.nivel <> 'normal'
                  order by 1 limit 10) r),
    'mais_chuva', (select coalesce(jsonb_agg(r.x order by r.ord), '[]') from (
                  select row_number() over (order by c.chuva_24h desc) as ord,
                         jsonb_build_object('ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf, 'slug', m.slug,
                                            'chuva_1h', round(c.chuva_1h::numeric, 1),
                                            'chuva_24h', round(c.chuva_24h::numeric, 1),
                                            'chuva_72h', round(c.chuva_72h::numeric, 1),
                                            'nivel', rain_level(c.chuva_1h, c.chuva_24h, c.chuva_72h)) as x
                  from chuva_mun c join municipalities m using (ibge_code)
                  where c.chuva_24h > 0
                  order by 1 limit 10) r),
    'pontos', (select coalesce(jsonb_agg(jsonb_build_array(
                  m.slug, round(st_x(st_pointonsurface(m.geom))::numeric, 3),
                  round(st_y(st_pointonsurface(m.geom))::numeric, 3), p.nivel, p.pessoas)), '[]')
               from por_mun p join municipalities m using (ibge_code) where m.geom is not null),
    'frescor', (select coalesce(jsonb_agg(jsonb_build_object('fonte', slug, 'provedor', provedor,
                                                            'dado_mais_recente', newest_ts, 'saude', saude)), '[]')
                from source_health where enabled),
    'gerado_em', now()
  )
$$;

-- Um setor de risco: dados do SGB, chuva, estações próximas e avisos que o tocam.
create or replace function risk_area_detail(p_id uuid)
returns jsonb language sql stable set search_path = public, extensions as $$
  with a as (
    select r.*, m.nome as mun_nome, m.uf, m.slug
    from risk_areas r join municipalities m using (ibge_code)
    where r.id = p_id and r.ativo
  ), mt as (
    select * from area_metrics_now where risk_area_id = p_id
  )
  select case when not exists (select 1 from a) then null else jsonb_build_object(
    'id', (select id from a),
    'municipio', (select jsonb_build_object('ibge', ibge_code, 'nome', mun_nome, 'uf', uf, 'slug', slug) from a),
    'origem', (select origem from a),
    'tipologia', (select tipologia from a),
    'grau', (select grau from a),
    'pessoas', (select pessoas from a),
    'domicilios', (select domicilios from a),
    'edificacoes', (select edificacoes from a),
    'data_referencia', (select data_referencia from a),
    'descricao', (select descricao from a),
    'nivel', coalesce((select nivel from mt), 'normal'),
    'nivel_chuva', coalesce((select nivel_chuva from mt), 'normal'),
    'severidade_externa', coalesce((select severidade_externa from mt), 'normal'),
    'chuva', (select jsonb_build_object('chuva_1h', round(chuva_1h::numeric, 1),
                                        'chuva_24h', round(chuva_24h::numeric, 1),
                                        'chuva_72h', round(chuva_72h::numeric, 1),
                                        'chuva_96h', round(chuva_96h::numeric, 1),
                                        'estacoes', estacoes_usadas, 'atualizado_em', atualizado_em) from mt),
    'geometry', (select st_asgeojson(st_simplifypreservetopology(geom, 0.00002), 6)::jsonb from a),
    'bbox', (select jsonb_build_array(st_xmin(e), st_ymin(e), st_xmax(e), st_ymax(e))
             from (select st_expand(geom, 0.01) e from a) b),
    'estacoes', (select coalesce(jsonb_agg(jsonb_build_object(
                    'nome', s.nome, 'provedor', s.provedor, 'distancia_km', round(s.distancia_km::numeric, 1),
                    'chuva_1h', round(r.chuva_1h::numeric, 1), 'chuva_24h', round(r.chuva_24h::numeric, 1),
                    'chuva_72h', round(r.chuva_72h::numeric, 1), 'medido_em', r.ts) order by s.distancia_km), '[]')
                 from a, lateral stations_near(a.geom, 10) s
                 left join station_rain_now r on r.station_id = s.station_id),
    'avisos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'provedor', e.provedor, 'evento', e.evento,
                                                           'severidade', e.severidade, 'fim', e.fim)), '[]')
               from mt, external_alerts e where e.id = any (mt.alertas_externos))
  ) end
$$;

-- Mapa da sala: acrescenta o nível combinado, a chuva de 1 h e domicílios.
create or replace function risk_area_features(p_ibge char(7), p_tolerance double precision default 0.00005)
returns jsonb language sql stable set search_path = public, extensions as $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'bbox', (select case when geom is null then null else jsonb_build_array(
                       st_xmin(geom), st_ymin(geom), st_xmax(geom), st_ymax(geom)) end
             from municipalities where ibge_code = p_ibge),
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'id', r.id,
        'geometry', st_asgeojson(st_simplifypreservetopology(r.geom, p_tolerance), 6)::jsonb,
        'properties', jsonb_build_object(
          'grau', r.grau,
          'tipologia', r.tipologia,
          'pessoas', r.pessoas,
          'domicilios', r.domicilios,
          'origem', r.origem,
          'data_referencia', r.data_referencia,
          'nivel', coalesce(m.nivel, 'normal'),
          'severidade_externa', coalesce(m.severidade_externa, 'normal'),
          'chuva_1h', round(m.chuva_1h::numeric, 1),
          'chuva_24h', round(m.chuva_24h::numeric, 1),
          'chuva_72h', round(m.chuva_72h::numeric, 1),
          'atualizado_em', m.atualizado_em)))
      from risk_areas r
      left join area_metrics_now m on m.risk_area_id = r.id
      where r.ibge_code = p_ibge and r.ativo), '[]'::jsonb)
  )
$$;

-- Saúde das fontes para a página pública de status (sem a mensagem de erro, que pode ter detalhe interno).
create or replace function sources_status()
returns jsonb language sql stable set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'fonte', h.slug, 'nome', s.nome, 'provedor', h.provedor, 'intervalo_s', h.interval_seconds,
           'ultima_coleta', h.last_run_at, 'ultimo_status', h.last_status, 'ultima_ok', h.last_ok_at,
           'dado_mais_recente', h.newest_ts, 'saude', h.saude,
           'coletas_24h', (select count(*) from source_runs r where r.source_id = h.source_id
                             and r.started_at > now() - interval '24 hours'),
           'falhas_24h', (select count(*) from source_runs r where r.source_id = h.source_id
                            and r.started_at > now() - interval '24 hours' and r.status = 'erro'),
           'latencia_ms', h.latency_ms)
         order by h.provedor, h.slug), '[]')
  from source_health h join data_sources s on s.id = h.source_id
  where h.enabled
$$;
