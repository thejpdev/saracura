-- Saracura · página inicial lenta depois do inventário da ANA
--
-- O inventário da ANA (saracura-worker ana-estacoes) cadastrou ~5 mil estações, a maioria desativada. A view
-- station_rain_public juntava de novo a tabela stations inteira com a chuva já calculada, e o Postgres escolheu
-- comparar cada estação com cada leitura (~33 milhões de comparações): national_overview passou de 3 s e caiu
-- por tempo esgotado. Agora código, nome e município já saem de station_rain_now, sem a segunda junção.
-- As colunas novas entram no fim das views (o Postgres só deixa acrescentar colunas no fim).

create or replace view station_rain_now with (security_invoker = true) as
with ult as (
  select station_id, max(ts) as ts
  from station_latest
  where variavel like 'chuva_acum_%' and ts > now() - interval '3 hours'
  group by station_id
), acc as (
  -- só as janelas da leitura mais recente; a que não veio nela é 0
  select l.station_id, u.ts,
         coalesce(max(l.valor) filter (where l.variavel = 'chuva_acum_1h'), 0)  as a1,
         coalesce(max(l.valor) filter (where l.variavel = 'chuva_acum_24h'), 0) as a24,
         coalesce(max(l.valor) filter (where l.variavel = 'chuva_acum_72h'), 0) as a72,
         coalesce(max(l.valor) filter (where l.variavel = 'chuva_acum_96h'), 0) as a96
  from ult u
  join station_latest l on l.station_id = u.station_id and l.ts = u.ts and l.variavel like 'chuva_acum_%'
  group by l.station_id, u.ts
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
), s as (
  select s.*,
         -- leitura recente sem nenhuma janela, mais nova que a última com chuva: não choveu
         s.ultima_leitura > now() - interval '3 hours' and s.ultima_leitura > coalesce(acc.ts, '-infinity') as seca,
         acc.station_id is not null as tem_acc, raw.station_id is not null as tem_raw,
         acc.a1, acc.a24, acc.a72, acc.a96, acc.ts as acc_ts, raw.r1, raw.r24, raw.r72, raw.r96, raw.ts as raw_ts
  from stations s
  left join acc on acc.station_id = s.id
  left join raw on raw.station_id = s.id
  where s.ativa and s.geom is not null
)
select s.id as station_id, s.provedor, s.geom,
       case when s.seca and not s.tem_raw then 0 when s.tem_acc then s.a1  else s.r1  end as chuva_1h,
       case when s.seca and not s.tem_raw then 0 when s.tem_acc then s.a24 else s.r24 end as chuva_24h,
       case when s.seca and not s.tem_raw then 0 when s.tem_acc then s.a72 else s.r72 end as chuva_72h,
       case when s.seca and not s.tem_raw then 0 when s.tem_acc then s.a96 else s.r96 end as chuva_96h,
       case when s.seca and not s.tem_raw then s.ultima_leitura else coalesce(s.acc_ts, s.raw_ts) end as ts,
       s.codigo, s.nome, s.ibge_code
from s
where s.tem_acc or s.tem_raw or s.seca;

create or replace view station_rain_checked with (security_invoker = true) as
with r as materialized (select * from station_rain_now)
select r.station_id, r.provedor, r.geom, r.chuva_1h, r.chuva_24h, r.chuva_72h, r.chuva_96h, r.ts,
       coalesce(
         (r.chuva_24h >= 100 and nb.n >= 2 and nb.mx24 < r.chuva_24h * 0.25)
         or (r.chuva_72h >= 150 and nb.n >= 2 and nb.mx72 < r.chuva_72h * 0.25), false) as suspeita,
       r.codigo, r.nome, r.ibge_code
from r
left join lateral (
  -- só roda para os poucos candidatos; o filtro constante evita o produto cartesiano
  select count(*) as n, max(o.chuva_24h) as mx24, max(o.chuva_72h) as mx72
  from r o
  where (r.chuva_24h >= 100 or r.chuva_72h >= 150)
    and o.station_id <> r.station_id
    and st_dwithin(o.geom::geography, r.geom::geography, 20000)
) nb on true;

-- Mesmas colunas de antes, sem juntar stations de novo
create or replace view station_rain_public with (security_invoker = true) as
select r.station_id, r.provedor, r.codigo, r.nome, r.ibge_code, r.geom,
       case when r.suspeita then null else r.chuva_1h  end as chuva_1h,
       case when r.suspeita then null else r.chuva_24h end as chuva_24h,
       case when r.suspeita then null else r.chuva_72h end as chuva_72h,
       case when r.suspeita then null else r.chuva_96h end as chuva_96h,
       r.ts, r.suspeita
from station_rain_checked r;
