-- Saracura · números do Brasil calculados pelo worker, não a cada visita
--
-- Em 04/11 os logs do Supabase mostravam POST /rpc/national_overview e /rpc/national_breakdown com 500 (57014,
-- "canceling statement due to statement timeout") em picos a cada ~10 min. Medido em pg_stat_statements:
-- as duas funções levavam ~1,2 s em média e até 3 s, e o papel anon tem limite de 3 s. Sozinhas rodam em
-- 0,1 a 0,6 s; passam de 3 s quando o site renova o cache (a cada 5 min) no mesmo minuto em que o worker roda
-- refresh_area_metrics, refresh_station_latest e os rollups, numa instância pequena (434 MB de RAM, swap em uso).
-- O site refaz a chamada e a segunda dá certo, mas cada pico gasta o dobro e enche o log de erro.
--
-- Agora as duas respostas são calculadas uma vez por rodada do worker (private.atualizar_brasil(), no fim de
-- refresh_state, sem o limite de 3 s) e guardadas em private.brasil_pronto. As funções públicas mantêm o nome,
-- os argumentos e o formato da resposta e só leem a linha guardada (~1 ms). Enquanto a linha não existe (banco
-- novo, worker ainda não rodou) elas calculam na hora, como antes.
-- Para mudar o cálculo, altere private.calc_national_overview() / private.calc_national_breakdown().
-- 'gerado_em' passa a ser a hora do cálculo pelo worker.

create table if not exists private.brasil_pronto (
  chave     text primary key,
  dados     jsonb not null,
  gerado_em timestamptz not null default now()
);
revoke all on private.brasil_pronto from public, anon, authenticated;

-- O cálculo de hoje (migrations 13 e 14) vira private.calc_*; o nome público fica para a leitura rápida
do $$ begin
  if to_regprocedure('private.calc_national_overview()') is null then
    alter function public.national_overview() rename to calc_national_overview;
    alter function public.calc_national_overview() set schema private;
  end if;
  if to_regprocedure('private.calc_national_breakdown()') is null then
    alter function public.national_breakdown() rename to calc_national_breakdown;
    alter function public.calc_national_breakdown() set schema private;
  end if;
end $$;
revoke execute on function private.calc_national_overview(), private.calc_national_breakdown()
  from public, anon, authenticated;

create or replace function private.atualizar_brasil() returns void
language sql set search_path = public, extensions as $$
  insert into private.brasil_pronto (chave, dados, gerado_em)
  values ('overview', private.calc_national_overview(), now()),
         ('breakdown', private.calc_national_breakdown(), now())
  on conflict (chave) do update set dados = excluded.dados, gerado_em = excluded.gerado_em;
$$;
revoke execute on function private.atualizar_brasil() from public, anon, authenticated;

create or replace function public.national_overview() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select dados from private.brasil_pronto where chave = 'overview'),
                  private.calc_national_overview());
$$;

create or replace function public.national_breakdown() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select dados from private.brasil_pronto where chave = 'breakdown'),
                  private.calc_national_breakdown());
$$;

revoke execute on function public.national_overview(), public.national_breakdown() from public;
grant execute on function public.national_overview(), public.national_breakdown() to anon, authenticated;
