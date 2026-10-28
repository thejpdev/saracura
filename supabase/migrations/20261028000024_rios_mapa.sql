-- Rios na sala de situação: a estação vem com a posição (só quando exata), para o card levar o mapa até ela.
create or replace function river_levels(p_ibge char(7), p_org uuid default null)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with st as (
    select s.id, s.codigo, s.nome, s.provedor, o.ts, o.valor,
           case when s.geom_precisao = 'exata' then s.geom end as geom
    from stations s
    cross join lateral (
      select o.ts, o.valor from observations o
      where o.station_id = s.id and o.variavel = 'nivel_cm' and o.ts > now() - interval '7 days'
      order by o.ts desc limit 1
    ) o
    where s.ibge_code = p_ibge and s.ativa
  ), x as (
    select st.*,
           -- nível de 6 e 24 h antes da última leitura (tolerância de 3 h para falhas da telemetria)
           (select o.valor from observations o
             where o.station_id = st.id and o.variavel = 'nivel_cm'
               and o.ts <= st.ts - interval '6 hours' and o.ts > st.ts - interval '9 hours'
             order by o.ts desc limit 1) as antes_6h,
           (select o.valor from observations o
             where o.station_id = st.id and o.variavel = 'nivel_cm'
               and o.ts <= st.ts - interval '24 hours' and o.ts > st.ts - interval '27 hours'
             order by o.ts desc limit 1) as antes_24h,
           c.atencao_cm, c.alerta_cm, c.alerta_maximo_cm, c.org_id is not null as tem_cotas
    from st
    left join station_stages c
      on c.station_id = st.id and c.org_id = p_org and p_org is not null and private.is_member(p_org)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'codigo', x.codigo, 'nome', x.nome, 'provedor', x.provedor,
           'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6),
           'medido_em', x.ts, 'nivel_cm', round(x.valor::numeric),
           'var_6h', round((x.valor - x.antes_6h)::numeric),
           'var_24h', round((x.valor - x.antes_24h)::numeric),
           'cotas', case when x.tem_cotas then jsonb_build_object(
                      'atencao', x.atencao_cm, 'alerta', x.alerta_cm, 'alerta_maximo', x.alerta_maximo_cm) end,
           'nivel', case when x.tem_cotas
                         then private.river_level(x.valor, x.atencao_cm, x.alerta_cm, x.alerta_maximo_cm) end,
           'pontos', (
             select jsonb_agg(jsonb_build_object('t', g.t, 'cm', round(h.ultimo::numeric)) order by g.t)
             from generate_series(date_trunc('hour', now()) - interval '71 hours', date_trunc('hour', now()),
                                  interval '1 hour') g (t)
             left join obs_hourly h on h.station_id = x.id and h.variavel = 'nivel_cm' and h.hora = g.t))
         order by x.nome nulls last, x.codigo), '[]')
  from x
$$;
