-- Saracura · banco abaixo do limite do plano grátis do Supabase (500 MB)
--
-- Medido em 28/10: 469 MB. Para onde ia o espaço:
-- 1. audit_log com 259 MB, quase tudo das cargas automáticas do worker (escolas, unidades de saúde, setores):
--    cada linha inserida ou atualizada sem usuário nem cliente virava um registro com a linha inteira em JSON.
--    Auditoria serve para saber quem do cliente mudou o quê; carga pública não entra mais, e a que entrou sai.
-- 2. Chuva crescendo uns 55 MB por dia: o CEMADEN manda 8 janelas de acumulado (1 h a 96 h) e todas iam para as
--    leituras brutas e para o histórico por hora. As telas só usam a janela de 1 h no histórico (as outras só
--    valem na leitura mais recente, que fica em station_latest). Agora o histórico por hora guarda só a de 1 h
--    (com 0 mm quando a estação mandou outra janela e não a de 1 h, a mesma regra de rain_hourly), e um total por
--    dia (obs_daily) alimenta o gráfico de 30 dias e o histórico longo.
-- 3. Retenção: leituras brutas das janelas do CEMADEN, 1 dia; demais leituras brutas, 8 dias (o rio usa até 7);
--    chuva por hora, 8 dias (o gráfico por hora mostra até 72 h; período mais antigo sai por dia); rio e chuva da
--    ANA por hora, 35 dias (máximo em 30 dias das cotas); total por dia, 400 dias.
--
-- Depois de aplicar, rode no SQL Editor (fora de transação) para o espaço voltar de fato:
--   vacuum full audit_log; vacuum full obs_hourly; vacuum full observations_2026_10;

-- ---------------------------------------------------------------------------
-- 1. Auditoria só do que o cliente muda
-- ---------------------------------------------------------------------------
create or replace function private.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  -- carga automática (worker): sem cliente e sem usuário, não há o que auditar
  if rec ->> 'org_id' is null and auth.uid() is null then
    return coalesce(new, old);
  end if;
  insert into audit_log (org_id, user_id, acao, entidade, entidade_id, antes, depois)
  values (
    (rec ->> 'org_id')::uuid,
    auth.uid(),
    tg_op,
    tg_table_name,
    rec ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

delete from audit_log where org_id is null and user_id is null;

-- ---------------------------------------------------------------------------
-- 2. Chuva por dia, por estação (dia do calendário de Brasília)
-- ---------------------------------------------------------------------------
create table if not exists obs_daily (
  station_id uuid not null references stations (id) on delete cascade,
  dia        date not null,
  mm         real not null,
  horas      smallint not null,               -- horas do dia com leitura
  primary key (station_id, dia)
);
alter table obs_daily enable row level security;
drop policy if exists auth_read on obs_daily;
create policy auth_read on obs_daily for select to authenticated using (true);

-- Refaz os totais dos dias de p_de a p_ate a partir do histórico por hora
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
    returning 1
  )
  select count(*)::int from ins
$$;

-- Os 35 dias que já existem viram total por dia antes de o histórico por hora encolher
select rollup_daily(((now() at time zone 'America/Sao_Paulo')::date - 35), (now() at time zone 'America/Sao_Paulo')::date);

-- ---------------------------------------------------------------------------
-- 3. Histórico por hora só com a janela de 1 h do CEMADEN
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
    returning 1
  )
  select count(*)::int from ins
$$;

-- As horas que já existem: marca 0 mm onde só havia outras janelas, depois tira as outras janelas
insert into obs_hourly (station_id, variavel, hora, soma, minimo, maximo, ultimo, n)
select station_id, 'chuva_acum_1h', hora, 0, 0, 0, 0, 0
from obs_hourly
where variavel like 'chuva_acum_%'
group by station_id, hora
having not bool_or(variavel = 'chuva_acum_1h')
on conflict do nothing;
delete from obs_hourly where variavel like 'chuva_acum_%' and variavel <> 'chuva_acum_1h';

-- ---------------------------------------------------------------------------
-- 4. Gráfico por dia lê o total por dia; período que já saiu do histórico por hora vira por dia
-- ---------------------------------------------------------------------------
create or replace function private.rain_points(p_ids uuid[], p_pesos double precision[], p_de timestamptz,
                                               p_ate timestamptz, p_dia boolean)
returns jsonb language sql stable set search_path = public, extensions as $$
  select case when p_dia then
    (with w as (
       select u.id, u.w from unnest(p_ids, p_pesos) as u(id, w)
     ), g as (
       select g.dia::date from generate_series((p_de at time zone 'America/Sao_Paulo')::date,
                                               ((p_ate - interval '1 second') at time zone 'America/Sao_Paulo')::date,
                                               interval '1 day') g(dia)
     ), d as (
       select o.dia, sum(o.mm * w.w) / nullif(sum(w.w), 0) as mm, max(o.horas)::int as horas
       from obs_daily o join w on w.id = o.station_id
       where o.dia >= (select min(dia) from g) and o.dia <= (select max(dia) from g)
       group by o.dia
     )
     select coalesce(jsonb_agg(jsonb_build_object('t', g.dia, 'mm', round(d.mm::numeric, 1),
                                                  'horas', coalesce(d.horas, 0)) order by g.dia), '[]')
     from g left join d on d.dia = g.dia)
  else
    (with g as (
       select g.t from generate_series(p_de, p_ate - interval '1 hour', interval '1 hour') g(t)
     ), s as (
       select g.t, r.mm from g left join private.rain_hourly(p_ids, p_pesos, p_de, p_ate) r on r.hora = g.t
     )
     select coalesce(jsonb_agg(jsonb_build_object('t', s.t, 'mm', round(s.mm::numeric, 1)) order by s.t), '[]') from s)
  end
$$;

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

-- ---------------------------------------------------------------------------
-- 5. Retenção (o worker chama de hora em hora)
-- ---------------------------------------------------------------------------
create or replace function private.aplicar_retencao() returns jsonb
language plpgsql as $$
declare
  a int; b int; c int; d int; e int;
begin
  delete from observations where variavel like 'chuva_acum_%' and ts < now() - interval '1 day';
  get diagnostics a = row_count;
  delete from observations where ts < now() - interval '8 days';
  get diagnostics b = row_count;
  delete from obs_hourly where variavel like 'chuva_acum_%' and hora < now() - interval '8 days';
  get diagnostics c = row_count;
  delete from obs_hourly where hora < now() - interval '35 days';
  get diagnostics d = row_count;
  delete from obs_daily where dia < current_date - 400;
  get diagnostics e = row_count;
  return jsonb_build_object('brutas_janelas', a, 'brutas', b, 'hora_chuva', c, 'hora', d, 'dia', e);
end $$;

revoke execute on function private.aplicar_retencao() from public, anon, authenticated;
revoke execute on function rollup_daily(date, date) from public, anon, authenticated;

select private.aplicar_retencao();
