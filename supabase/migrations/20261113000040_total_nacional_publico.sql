-- Saracura · números do Brasil só com setores públicos
--
-- Até a migration 36, national_overview() rodava com o papel de quem abria a página (anônimo) e o RLS escondia os
-- setores próprios que cada cliente cadastra no painel. A 36 passou o cálculo para o worker (dono das tabelas, sem
-- RLS), e esses setores começaram a entrar nos totais e no mapa da página inicial: número de setores, pessoas,
-- municípios com setor e o nível de cada ponto. Não vazava a geometria nem o nome, mas mudava números públicos com
-- dado privado de cliente. national_breakdown() já filtrava só os setores do SGB e fica como está.
-- Aqui o cálculo volta a contar só os setores sem dono (os públicos), como antes da 36.

create or replace function private.calc_national_overview()
returns jsonb language sql stable set search_path = public, extensions as $$
  with av as (
    select * from external_alerts where inicio <= now() and (fim is null or fim > now())
  ), am as (
    select r.ibge_code, r.pessoas, coalesce(mt.nivel, 'normal') as nivel, mt.chuva_24h, mt.chuva_72h
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo and r.org_id is null  -- só os setores públicos; os próprios de cada cliente ficam no painel dele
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
    from station_rain_public where ibge_code is not null and not suspeita group by ibge_code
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
                  round(st_y(st_pointonsurface(m.geom))::numeric, 3), p.nivel, p.pessoas,
                  m.nome || ' (' || m.uf || ')')), '[]')
               from por_mun p join municipalities m using (ibge_code) where m.geom is not null),
    'frescor', (select coalesce(jsonb_agg(jsonb_build_object('fonte', slug, 'provedor', provedor,
                                                            'dado_mais_recente', newest_ts, 'saude', saude)), '[]')
                from source_health where enabled),
    'gerado_em', now()
  )
$$;

revoke execute on function private.calc_national_overview() from public, anon, authenticated;

-- corrige já a linha guardada, sem esperar a próxima rodada do worker
select private.atualizar_brasil();
