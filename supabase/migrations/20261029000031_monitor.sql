-- Saracura · saber quando a coleta para
--
-- Se o worker cair numa madrugada de chuva, ninguém pode descobrir pelo cliente. Duas peças:
-- 1. worker_heartbeat: o worker grava aqui a cada volta do loop (de 30 em 30 s). Sem batida há mais de 10 min,
--    o processo morreu ou travou, mesmo que as fontes públicas estejam no ar.
-- 2. system_status(): resumo para a página /status e para o endereço /api/status, que um monitor externo
--    (UptimeRobot, Better Stack, healthchecks) consulta de 5 em 5 min. Responde "ok" só quando o worker bateu
--    há pouco e alguma fonte de tempo real (intervalo de até 30 min) teve coleta bem-sucedida nos últimos 30 min.

create table if not exists worker_heartbeat (
  id          smallint primary key default 1 check (id = 1),   -- uma linha só: o processo de produção
  batida_em   timestamptz not null default now(),
  iniciado_em timestamptz not null default now(),              -- quando o processo atual subiu
  ciclos      bigint not null default 0                        -- voltas do loop desde que subiu
);
alter table worker_heartbeat enable row level security;
-- público como a saúde das fontes: só diz se a coleta está viva
drop policy if exists read_heartbeat on worker_heartbeat;
create policy read_heartbeat on worker_heartbeat for select using (true);
grant select on worker_heartbeat to anon, authenticated;

create or replace function system_status()
returns jsonb language sql stable set search_path = public, extensions as $$
  with tempo_real as (
    select h.* from source_health h where h.enabled and h.interval_seconds <= 1800
  ), r as (
    select
      (select batida_em from worker_heartbeat where id = 1) as batida,
      (select iniciado_em from worker_heartbeat where id = 1) as iniciado,
      (select max(last_ok_at) from tempo_real) as coleta_ok,
      (select count(*) from source_health where enabled) as fontes,
      (select count(*) from source_health where enabled and saude = 'ok') as em_dia,
      (select coalesce(jsonb_agg(slug order by slug), '[]') from source_health where enabled and saude <> 'ok')
        as atrasadas
  )
  select jsonb_build_object(
    'ok', coalesce(batida > now() - interval '10 minutes', false)
          and coalesce(coleta_ok > now() - interval '30 minutes', false),
    'situacao', case
                  when batida is null or batida <= now() - interval '10 minutes' then 'worker_parado'
                  when coleta_ok is null or coleta_ok <= now() - interval '30 minutes' then 'coleta_atrasada'
                  when em_dia < fontes then 'fonte_atrasada'
                  else 'ok'
                end,
    'agora', now(),
    'worker_batida', batida,
    'worker_desde', iniciado,
    'ultima_coleta_ok', coleta_ok,
    'minutos_sem_coleta', case when coleta_ok is null then null
                               else floor(extract(epoch from now() - coleta_ok) / 60)::int end,
    'limite_minutos', 30,
    'fontes', fontes,
    'fontes_em_dia', em_dia,
    'fontes_atrasadas', atrasadas)
  from r
$$;

revoke execute on function system_status() from public;
grant execute on function system_status() to anon, authenticated;
