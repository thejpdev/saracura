-- Saracura · dados do mapa da sala de situação
-- Áreas de risco de um município como GeoJSON (FeatureCollection), já com a métrica atual,
-- e o retângulo do município para enquadrar o mapa. SECURITY INVOKER: respeita o RLS
-- (anon vê só a base pública; o membro vê também as áreas próprias da organização).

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
          'origem', r.origem,
          'data_referencia', r.data_referencia,
          'nivel', coalesce(m.severidade_externa, 'normal'),
          'chuva_24h', round(m.chuva_24h::numeric, 1),
          'chuva_72h', round(m.chuva_72h::numeric, 1),
          'atualizado_em', m.atualizado_em)))
      from risk_areas r
      left join area_metrics_now m on m.risk_area_id = r.id
      where r.ibge_code = p_ibge and r.ativo), '[]'::jsonb)
  )
$$;
