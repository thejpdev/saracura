-- Saracura · chuva prevista em mm (ECMWF Open Data)
--
-- A previsão do INMET é só texto ("Pancadas de chuva"), sem a quantidade. O modelo IFS do ECMWF é aberto (CC BY 4.0,
-- uso comercial permitido citando a fonte) e dá a chuva acumulada de 3 em 3 horas até 6 dias. O worker baixa só a
-- chuva de cada rodada nova (4 por dia), tira a média dos pontos da grade (0,25°, uns 28 km) que caem dentro de cada
-- município dos clientes e grava aqui o acumulado desde o início da rodada. Daí saem os mm de cada período da
-- previsão (manhã, tarde, noite, dia) e os totais das próximas 24 e 72 horas.
--
-- Por que por município e não por setor: um ponto da grade cobre uns 28 km, então todos os setores de um município
-- ficam com quase o mesmo número; a média do município é o número honesto.

create table if not exists rain_forecast (
  ibge_code   char(7) primary key references municipalities (ibge_code) on delete cascade,
  rodada      timestamptz not null,               -- hora (UTC) da rodada do modelo
  passo_h     smallint not null default 3,
  acum_mm     real[] not null,                    -- acum_mm[k]: chuva de rodada até rodada + (k-1) * passo_h
  pontos      smallint not null default 1,        -- pontos da grade usados na média
  coletado_em timestamptz not null default now()
);
alter table rain_forecast enable row level security;
drop policy if exists public_read on rain_forecast;
create policy public_read on rain_forecast for select using (true);
grant select on rain_forecast to anon, authenticated;

-- Chuva acumulada até t (interpolada entre os passos); nulo se t passa do fim da previsão
create or replace function private.acum_ate(f rain_forecast, t timestamptz)
returns double precision language sql immutable as $$
  select case
    when h <= 0 then 0
    when k + 1 >= cardinality(f.acum_mm) then
      case when k + 1 = cardinality(f.acum_mm) and fr = 0 then f.acum_mm[k + 1] end
    else f.acum_mm[k + 1] + fr * (f.acum_mm[k + 2] - f.acum_mm[k + 1])
  end
  from (select extract(epoch from t - f.rodada) / 3600.0 as h) a,
       lateral (select floor(a.h / f.passo_h)::int as k) b,
       lateral (select a.h / f.passo_h - b.k as fr) c
$$;

-- mm previstos entre de e ate, contando só o que ainda não passou
create or replace function private.chuva_prevista(f rain_forecast, de timestamptz, ate timestamptz)
returns numeric language sql stable as $$
  select round(greatest(d, 0)::numeric, 1)
  from (select private.acum_ate(f, ate) - private.acum_ate(f, greatest(de, now())) as d) x
  where ate > now() and d is not null
$$;

-- A previsão do INMET, agora com os mm de cada período e os totais das próximas 24 e 72 horas
create or replace function municipality_forecast(p_ibge char(7))
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with rf as (select * from rain_forecast where ibge_code = p_ibge and rodada > now() - interval '2 days'),
  p as (
    select f.*,
           (f.dia + case f.periodo when 'manha' then time '06:00' when 'tarde' then time '12:00'
                                   when 'noite' then time '18:00' else time '00:00' end)
             at time zone 'America/Sao_Paulo' as de,
           (f.dia + case f.periodo when 'manha' then interval '12 hours' when 'tarde' then interval '18 hours'
                                   else interval '24 hours' end)
             at time zone 'America/Sao_Paulo' as ate
    from forecasts f
    where f.ibge_code = p_ibge and f.dia >= (now() at time zone 'America/Sao_Paulo')::date
  )
  select jsonb_build_object(
    'coletado_em', (select max(coletado_em) from p),
    'periodos', coalesce((select jsonb_agg(jsonb_build_object(
                  'dia', p.dia, 'periodo', p.periodo, 'resumo', p.resumo, 'chuva', p.chuva,
                  'temp_min', p.temp_min, 'temp_max', p.temp_max,
                  'umidade_min', p.umidade_min, 'umidade_max', p.umidade_max, 'vento', p.vento,
                  'mm', (select private.chuva_prevista(rf, p.de, p.ate) from rf))
                order by p.dia, array_position(array['manha', 'tarde', 'noite', 'dia'], p.periodo)) from p), '[]'),
    'mm', (select jsonb_build_object(
             'rodada', rf.rodada,
             'h24', private.chuva_prevista(rf, now(), now() + interval '24 hours'),
             'h72', private.chuva_prevista(rf, now(), now() + interval '72 hours'))
           from rf)
  )
$$;

revoke execute on function private.acum_ate(rain_forecast, timestamptz) from public, anon, authenticated;
revoke execute on function private.chuva_prevista(rain_forecast, timestamptz, timestamptz) from public, anon, authenticated;
