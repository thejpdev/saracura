-- Saracura · banco com tamanho fixo no plano grátis (500 MB), sem depender de limpeza manual
--
-- Medido em 11/11 (8 dias depois de o projeto novo subir): 418 MB, 84 % do limite. O banco tinha parado de
-- crescer porque as janelas de retenção já estavam cheias, mas parou alto demais. Para onde ia o espaço:
-- 1. Leituras brutas das 8 janelas de acumulado do CEMADEN (1 h a 96 h), ~3.400 estações a cada 10 min,
--    guardadas por 1 dia: 370 mil linhas, 111 MB. Quem lê essas linhas: refresh_station_latest (só a leitura mais
--    nova de cada estação) e rollup_hourly (últimas 3 h). Passam a ficar 6 horas (sobra o dobro do que é lido).
--    Efeito colateral bom: refresh_station_latest, a consulta mais pesada do banco (6 s a cada rodada), lia o dia
--    inteiro dessas linhas; passa a ler 6 h delas.
-- 2. Chuva por hora (obs_hourly) por 8 dias: 460 mil linhas, 124 MB. O gráfico por hora abre em 72 h; período
--    maior sai por dia (obs_daily). Passa a ficar 4 dias, e o histórico muda para "por dia" a partir de 3 dias.
-- 3. Total por dia (obs_daily) guardado por 400 dias, crescendo ~0,6 MB por dia (~220 MB em um ano), mas o
--    histórico só consulta até 31 dias. Passa a ficar 90 dias.
-- 4. Registro de cada coleta (source_runs) sem retenção nenhuma: ~550 linhas por dia. Passa a ficar 30 dias,
--    mantendo sempre a última coleta e a última coleta boa de cada fonte (a página /status usa as duas).
-- 5. Avisos externos (INMET etc.) guardam a resposta original da fonte (coluna raw), que nenhuma tela lê: 122
--    avisos ocupavam 7,8 MB, ~0,5 MB por dia. A resposta original sai 7 dias depois de o aviso acabar; o aviso fica.
--
-- Tamanho esperado depois disso: ~300 MB e estável (dados de referência ~160 MB + séries com prazo fixo).
--
-- DELETE não devolve espaço ao disco (só deixa para reuso). Depois de aplicar, rode UMA vez no SQL Editor, cada
-- linha sozinha (fora de transação; cada uma trava a tabela por alguns segundos):
--   select private.aplicar_retencao();
--   vacuum full obs_hourly;
--   vacuum full observations_2026_11;
--   vacuum full obs_daily;
--   vacuum full external_alerts;

create or replace function private.aplicar_retencao() returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  a int; b int; c int; d int; e int; f int;
  partes text[];
begin
  delete from observations where variavel like 'chuva_acum_%' and ts < now() - interval '6 hours';
  get diagnostics a = row_count;
  delete from observations where ts < now() - interval '8 days';
  get diagnostics b = row_count;
  delete from obs_hourly where variavel like 'chuva_acum_%' and hora < now() - interval '4 days';
  get diagnostics c = row_count;
  delete from obs_hourly where hora < now() - interval '35 days';
  get diagnostics d = row_count;
  delete from obs_daily where dia < current_date - 90;
  get diagnostics e = row_count;
  delete from source_runs r
  where r.started_at < now() - interval '30 days'
    and r.id not in (select distinct on (source_id) id from source_runs order by source_id, started_at desc)
    and r.id not in (select distinct on (source_id) id from source_runs
                     where status in ('ok', 'sem_mudanca') order by source_id, started_at desc);
  get diagnostics f = row_count;
  update external_alerts set raw = null where raw is not null and fim < now() - interval '7 days';
  -- partição de mês que já terminou há mais de 8 dias está vazia (ou quase): sai inteira
  perform ensure_observation_partitions();
  select coalesce(array_agg(p), '{}') into partes from drop_old_observation_partitions(interval '9 days') p;
  return jsonb_build_object('brutas_janelas', a, 'brutas', b, 'hora_chuva', c, 'hora', d, 'dia', e,
                            'coletas', f, 'particoes_removidas', partes);
end $$;

revoke execute on function private.aplicar_retencao() from public, anon, authenticated;

-- Histórico de chuva: igual à migration 32, mas a chuva por hora agora fica 4 dias (antes 8)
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
  -- a chuva por hora fica 4 dias: período que começa antes de 3 dias sai por dia
  if v_de < now() - interval '3 days' then
    v_dia := true;
  end if;
  if v_dia then
    v_de := (date_trunc('day', v_de at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo';
  end if;
  select coalesce(array_agg(c.station_id), '{}') into v_sus from station_rain_checked c where c.suspeita;

  if p_area is not null then
    -- mesmas estações e pesos do cálculo do nível (refresh_area_metrics)
    with st as (
      select s.id, s.nome, s.provedor, d.d_km as d
      from area_station_dist d
      join stations s on s.id = d.station_id and s.ativa and s.geom is not null
      where d.risk_area_id = p_area and s.id <> all (v_sus)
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
