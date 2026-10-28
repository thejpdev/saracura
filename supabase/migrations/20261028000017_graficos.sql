-- Saracura · séries para os gráficos (chuva hora a hora e por dia, coletas das fontes)
-- Tudo sai pronto e somado do banco: no máximo ~750 pontos por gráfico.
--
-- Chuva de uma estação numa hora: soma das leituras de "chuva_mm" (ANA) ou, quando a fonte só manda acumulados
-- móveis (CEMADEN), o último "acumulado em 1 h" da hora. Por isso o menor detalhe é a hora: o CEMADEN não
-- manda a chuva de cada 10 minutos, só janelas móveis. Hora sem nenhuma leitura fica vazia (nunca zero).

-- Média ponderada hora a hora de um conjunto de estações (peso = p_pesos na mesma ordem de p_ids).
create or replace function private.rain_hourly(p_ids uuid[], p_pesos double precision[], p_de timestamptz, p_ate timestamptz)
returns table (hora timestamptz, mm double precision)
language sql stable set search_path = public, extensions as $$
  with w as (
    select u.id, u.w from unnest(p_ids, p_pesos) as u(id, w)
  ), est as (
    select h.station_id, h.hora,
           coalesce(max(h.soma) filter (where h.variavel = 'chuva_mm'),
                    max(h.ultimo) filter (where h.variavel = 'chuva_acum_1h'),
                    -- o CEMADEN manda a janela vazia quando não choveu: estação que mandou outra janela nesta
                    -- hora e não mandou a de 1 h teve 0 mm na hora
                    case when bool_or(h.variavel like 'chuva_acum_%') then 0 end) as mm
    from obs_hourly h
    where h.station_id = any (p_ids)
      and (h.variavel = 'chuva_mm' or h.variavel like 'chuva_acum_%')
      and h.hora >= p_de and h.hora < p_ate
    group by h.station_id, h.hora
  )
  select est.hora, sum(est.mm * w.w) / nullif(sum(w.w), 0)
  from est join w on w.id = est.station_id
  where est.mm is not null
  group by est.hora
$$;

-- Pontos do gráfico: uma barra por hora, ou por dia do calendário de Brasília (com quantas horas tinham dado).
create or replace function private.rain_points(p_ids uuid[], p_pesos double precision[], p_de timestamptz,
                                               p_ate timestamptz, p_dia boolean)
returns jsonb language sql stable set search_path = public, extensions as $$
  with g as (
    select g.t from generate_series(p_de, p_ate - interval '1 hour', interval '1 hour') g(t)
  ), s as (
    select g.t, r.mm from g left join private.rain_hourly(p_ids, p_pesos, p_de, p_ate) r on r.hora = g.t
  )
  select case when p_dia then
    (select coalesce(jsonb_agg(jsonb_build_object('t', d.dia, 'mm', round(d.mm::numeric, 1), 'horas', d.horas) order by d.dia), '[]')
     from (select (s.t at time zone 'America/Sao_Paulo')::date as dia, sum(s.mm) as mm, count(s.mm)::int as horas
           from s group by 1) d)
  else
    (select coalesce(jsonb_agg(jsonb_build_object('t', s.t, 'mm', round(s.mm::numeric, 1)) order by s.t), '[]') from s)
  end
$$;

-- Série de chuva de um setor (média das estações a até 10 km, a mais perto pesa mais, como no cálculo do nível)
-- ou de um município (a estação com mais chuva no período, a mesma lógica da "maior chuva" da página).
-- Estação com leitura em verificação fica de fora. p_resolucao: 'hora' ou 'dia'. Período máximo: 31 dias.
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
  if v_dia then
    v_de := (date_trunc('day', v_de at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo';
  end if;
  select coalesce(array_agg(c.station_id), '{}') into v_sus from station_rain_checked c where c.suspeita;

  if p_area is not null then
    -- mesmas estações e pesos do cálculo do nível (refresh_area_metrics)
    with st as (
      select s.id, s.nome, s.provedor,
             st_distance(a.geom::geography, s.geom::geography) / 1000.0 as d
      from risk_areas a
      join stations s on s.ativa and s.geom is not null
       and st_dwithin(a.geom, s.geom, 10 / 80.0)
       and st_dwithin(a.geom::geography, s.geom::geography, 10000)
      where a.id = p_area and s.id <> all (v_sus)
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
    select u.id, (select sum(r.mm) from private.rain_hourly(array[u.id], array[1::double precision], v_de, v_ate) r) as mm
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

-- Coletas das fontes públicas nas últimas 24 h, hora a hora: quantas deram certo e quantas falharam.
create or replace function sources_runs_24h()
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with h as (
    select g.t from generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') g(t)
  ), runs as (
    select r.source_id, date_trunc('hour', r.started_at) as t,
           count(*) filter (where r.status <> 'erro') as ok, count(*) filter (where r.status = 'erro') as erro
    from source_runs r
    where r.started_at >= date_trunc('hour', now()) - interval '23 hours'
    group by 1, 2
  )
  select coalesce(jsonb_object_agg(ds.slug, (
           select jsonb_agg(jsonb_build_object('t', h.t, 'ok', coalesce(r.ok, 0), 'erro', coalesce(r.erro, 0)) order by h.t)
           from h left join runs r on r.source_id = ds.id and r.t = h.t)), '{}')
  from data_sources ds
  where ds.owner_org_id is null and ds.enabled
$$;

revoke execute on function private.rain_hourly(uuid[], double precision[], timestamptz, timestamptz),
                           private.rain_points(uuid[], double precision[], timestamptz, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function rain_history(char, uuid, timestamptz, timestamptz, text), sources_runs_24h() to anon, authenticated;
