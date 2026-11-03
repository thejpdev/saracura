-- Saracura · avisar antes de o banco encher e não deixar partição velha ocupando espaço
--
-- O projeto antigo caiu em 30/10 depois de dias perto do limite do plano grátis (500 MB) e da cota de disco.
-- Medido no projeto novo em 03/11: 235 MB, estável (a retenção de 1 e 8 dias já segura as leituras brutas).
-- Duas peças:
-- 1. aplicar_retencao() (o worker chama de hora em hora) também cria as partições mensais dos próximos meses e
--    apaga as de meses inteiros já fora da retenção. Antes, a partição de outubro ficou com 73 MB para 1.956 linhas:
--    DELETE não devolve espaço, DROP devolve na hora.
-- 2. system_status() passa a olhar o tamanho do banco: acima de 400 MB (80%) vira "banco_cheio" e /api/status
--    responde 503, que é o que o monitor externo (UptimeRobot etc.) usa para mandar o aviso.

create or replace function private.aplicar_retencao() returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  a int; b int; c int; d int; e int;
  partes text[];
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
  -- partição de mês que já terminou há mais de 8 dias está vazia (ou quase): sai inteira
  perform ensure_observation_partitions();
  select coalesce(array_agg(p), '{}') into partes from drop_old_observation_partitions(interval '9 days') p;
  return jsonb_build_object('brutas_janelas', a, 'brutas', b, 'hora_chuva', c, 'hora', d, 'dia', e,
                            'particoes_removidas', partes);
end $$;

revoke execute on function private.aplicar_retencao() from public, anon, authenticated;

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
        as atrasadas,
      (pg_database_size(current_database()) / 1048576)::int as banco_mb
  )
  select jsonb_build_object(
    'ok', coalesce(batida > now() - interval '10 minutes', false)
          and coalesce(coleta_ok > now() - interval '30 minutes', false)
          and banco_mb < 400,
    'situacao', case
                  when batida is null or batida <= now() - interval '10 minutes' then 'worker_parado'
                  when coleta_ok is null or coleta_ok <= now() - interval '30 minutes' then 'coleta_atrasada'
                  when banco_mb >= 400 then 'banco_cheio'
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
    'fontes_atrasadas', atrasadas,
    'banco_mb', banco_mb,
    'banco_limite_mb', 500)
  from r
$$;

revoke execute on function system_status() from public;
grant execute on function system_status() to anon, authenticated;
