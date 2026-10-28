-- Saracura · nível dos rios (ANA) e previsão do tempo (INMET)
--
-- Rios: as estações da ANA mandam o nível da régua em cm a cada 15 minutos. A página mostra o nível de agora,
-- quanto subiu ou desceu em 6 h e 24 h e o gráfico das últimas 72 h. Cada cliente pode dizer em que cota da
-- régua o rio pede atenção, alerta ou alerta máximo naquela estação (cada rio tem a sua régua: não existe uma
-- referência nacional). Por enquanto a cota só aparece nas telas; não muda o nível dos setores nem manda e-mail.
--
-- Previsão: a do INMET por município, de manhã, tarde e noite nos 2 primeiros dias e por dia nos 3 seguintes.
-- É texto ("muitas nuvens com chuva isolada"), sem a quantidade em mm. O worker coleta a cada 3 h para os
-- municípios dos clientes e guarda também uma classificação da chuva tirada do texto.

-- ---------------------------------------------------------------------------
-- Cotas dos rios, por cliente e estação
-- ---------------------------------------------------------------------------
create table if not exists station_stages (
  org_id           uuid not null references organizations (id) on delete cascade,
  station_id       uuid not null references stations (id) on delete cascade,
  atencao_cm       numeric check (atencao_cm > 0),
  alerta_cm        numeric check (alerta_cm > 0),
  alerta_maximo_cm numeric check (alerta_maximo_cm > 0),
  updated_at       timestamptz not null default now(),
  primary key (org_id, station_id)
);
alter table station_stages enable row level security;
create policy member_read on station_stages for select to authenticated using (private.is_member(org_id));

-- Nível do rio pelas cotas (a mais alta que o nível alcançou)
create or replace function private.river_level(p_cm double precision, p_atencao numeric, p_alerta numeric, p_maximo numeric)
returns alert_level language sql immutable as $$
  select case
    when p_cm is null then 'normal'
    when p_cm >= p_maximo then 'alerta_maximo'
    when p_cm >= p_alerta then 'alerta'
    when p_cm >= p_atencao then 'atencao'
    else 'normal' end::alert_level
$$;

-- Estações com nível de rio no município (leitura nos últimos 7 dias). Com p_org de quem é membro, vêm as cotas
-- do cliente e o nível por elas. pontos: o último nível de cada hora das últimas 72 h (hora sem leitura = nulo).
create or replace function river_levels(p_ibge char(7), p_org uuid default null)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with st as (
    select s.id, s.codigo, s.nome, s.provedor, o.ts, o.valor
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

-- Cotas de todas as estações de rio dos municípios do cliente (tela Alertas)
create or replace function org_river_stages(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id, 'codigo', s.codigo, 'nome', s.nome, 'municipio', m.nome, 'uf', m.uf,
             'nivel_cm', (select round(o.valor::numeric) from observations o
                          where o.station_id = s.id and o.variavel = 'nivel_cm' and o.ts > now() - interval '7 days'
                          order by o.ts desc limit 1),
             'max_30d', (select round(max(h.maximo)::numeric) from obs_hourly h
                         where h.station_id = s.id and h.variavel = 'nivel_cm' and h.hora > now() - interval '30 days'),
             'atencao', c.atencao_cm, 'alerta', c.alerta_cm, 'alerta_maximo', c.alerta_maximo_cm)
           order by m.nome, s.nome)
    from org_municipalities om
    join municipalities m on m.ibge_code = om.ibge_code
    join stations s on s.ibge_code = om.ibge_code and s.ativa
    left join station_stages c on c.org_id = p_org and c.station_id = s.id
    where om.org_id = p_org
      and exists (select 1 from obs_hourly h where h.station_id = s.id and h.variavel = 'nivel_cm'
                  and h.hora > now() - interval '30 days')
  ), '[]') end
$$;

-- p_cotas: [{"station": "<uuid>", "atencao": 300, "alerta": 450, "alerta_maximo": 600}, ...] (vazio = sem cota)
create or replace function save_river_stages(p_org uuid, p_cotas jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar as cotas.' using errcode = 'P0001';
  end if;

  drop table if exists _cotas;
  create temp table _cotas on commit drop as
    select x.station, x.atencao, x.alerta, x.alerta_maximo
    from jsonb_to_recordset(p_cotas) as x (station uuid, atencao numeric, alerta numeric, alerta_maximo numeric)
    join stations s on s.id = x.station
    join org_municipalities om on om.org_id = p_org and om.ibge_code = s.ibge_code;

  if exists (select 1 from _cotas where coalesce(atencao, 1) <= 0 or coalesce(alerta, 1) <= 0
                                     or coalesce(alerta_maximo, 1) <= 0) then
    raise exception 'Use cotas maiores que zero (ou deixe em branco).' using errcode = 'P0001';
  end if;
  if exists (select 1 from _cotas
             where alerta < atencao or alerta_maximo < alerta or alerta_maximo < atencao) then
    raise exception 'Cada cota precisa ser maior ou igual à do nível de baixo.' using errcode = 'P0001';
  end if;

  delete from station_stages c using _cotas x where c.org_id = p_org and c.station_id = x.station;
  insert into station_stages (org_id, station_id, atencao_cm, alerta_cm, alerta_maximo_cm)
  select p_org, station, atencao, alerta, alerta_maximo from _cotas
  where coalesce(atencao, alerta, alerta_maximo) is not null;
  return org_river_stages(p_org);
end $$;

-- ---------------------------------------------------------------------------
-- Previsão do tempo (INMET)
-- ---------------------------------------------------------------------------
create table if not exists forecasts (
  ibge_code   char(7) not null references municipalities (ibge_code) on delete cascade,
  dia         date not null,
  periodo     text not null check (periodo in ('manha', 'tarde', 'noite', 'dia')),
  resumo      text,
  -- tirada do texto: sem chuva, possibilidade, chuva, chuva forte ou com trovoada
  chuva       text not null default 'sem' check (chuva in ('sem', 'possivel', 'chuva', 'forte')),
  temp_min    numeric,
  temp_max    numeric,
  umidade_min numeric,
  umidade_max numeric,
  vento       text,
  fonte       text not null default 'inmet',
  coletado_em timestamptz not null default now(),
  primary key (ibge_code, dia, periodo)
);
alter table forecasts enable row level security;
create policy public_read on forecasts for select using (true);

-- Previsão de hoje em diante (calendário de Brasília), na ordem do tempo
create or replace function municipality_forecast(p_ibge char(7))
returns jsonb language sql stable set search_path = public, extensions as $$
  select jsonb_build_object(
    'coletado_em', max(f.coletado_em),
    'periodos', coalesce(jsonb_agg(jsonb_build_object(
                  'dia', f.dia, 'periodo', f.periodo, 'resumo', f.resumo, 'chuva', f.chuva,
                  'temp_min', f.temp_min, 'temp_max', f.temp_max,
                  'umidade_min', f.umidade_min, 'umidade_max', f.umidade_max, 'vento', f.vento)
                order by f.dia, array_position(array['manha', 'tarde', 'noite', 'dia'], f.periodo)), '[]'))
  from forecasts f
  where f.ibge_code = p_ibge and f.dia >= (now() at time zone 'America/Sao_Paulo')::date
$$;

revoke execute on function private.river_level(double precision, numeric, numeric, numeric) from public, anon, authenticated;
revoke execute on function save_river_stages(uuid, jsonb), org_river_stages(uuid) from public, anon;
grant execute on function save_river_stages(uuid, jsonb), org_river_stages(uuid) to authenticated;
