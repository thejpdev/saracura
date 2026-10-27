-- Saracura · "Acontecendo agora": feed curto com as mudanças importantes, gerado pelo worker a cada coleta

-- Último nível conhecido de cada município (para detectar subidas e quedas)
create table municipality_level_state (
  ibge_code        char(7) primary key references municipalities (ibge_code) on delete cascade,
  nivel            alert_level not null,
  pessoas_em_nivel integer not null default 0,
  atualizado_em    timestamptz not null default now()
);

create table public_events (
  id         bigint generated always as identity primary key,
  tipo       text not null check (tipo in ('nivel_subiu', 'nivel_subiu_grupo', 'nivel_normalizou', 'aviso_novo', 'chuva_extrema')),
  ibge_code  char(7) references municipalities (ibge_code) on delete cascade,
  uf         char(2),
  nivel      alert_level not null,
  titulo     text not null,
  resumo     text,
  detalhe    jsonb not null default '{}',
  criado_em  timestamptz not null default now()
);
create index public_events_recent_idx on public_events (criado_em desc);
create index public_events_mun_idx on public_events (ibge_code, tipo, criado_em desc);

alter table municipality_level_state enable row level security;
alter table public_events enable row level security;
create policy public_read on public_events for select using (true);
-- municipality_level_state: só o worker (dono das tabelas) lê e escreve

create or replace function level_label(p alert_level) returns text
language sql immutable as $$
  select case p when 'atencao' then 'atenção' when 'alerta' then 'alerta' when 'alerta_maximo' then 'alerta máximo'
                else 'normal' end
$$;

-- ---------------------------------------------------------------------------
-- Gera os eventos. Regras para o feed não virar ruído:
--  · só subidas de nível: alerta ou acima sempre; atenção só com 1.000 pessoas ou mais nos setores;
--  · o mesmo município no mesmo nível (ou acima) gera no máximo um evento a cada 6 h;
--  · mais de 3 municípios do mesmo estado subindo juntos para o mesmo nível viram um evento só;
--  · volta ao normal só para quem estava em alerta ou acima;
--  · aviso novo do INMET só de perigo ou grande perigo; chuva extrema no máximo uma vez a cada 12 h por município;
--  · na primeira execução só grava o estado, sem eventos (senão o feed nasceria com centenas de itens).
-- ---------------------------------------------------------------------------
create or replace function record_public_events() returns int
language plpgsql set search_path = public, extensions as $$
declare
  primeira boolean := not exists (select 1 from municipality_level_state);
  n int := 0;
  k int;
begin
  drop table if exists _agora;
  drop table if exists _sobe;
  create temp table _agora on commit drop as
    select r.ibge_code,
           max(coalesce(mt.nivel, 'normal')) as nivel,
           coalesce(sum(r.pessoas) filter (where coalesce(mt.nivel, 'normal') <> 'normal'), 0)::int as pessoas_em_nivel,
           count(*) filter (where coalesce(mt.nivel, 'normal') <> 'normal')::int as setores_em_nivel,
           max(mt.chuva_72h) as chuva_72h,
           max(mt.severidade_externa) as severidade_externa
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo and r.origem = 'sgb'
    group by r.ibge_code;

  if not primeira then
    create temp table _sobe on commit drop as
      select a.*, m.nome, m.uf, m.slug
      from _agora a
      join municipalities m using (ibge_code)
      left join municipality_level_state s using (ibge_code)
      where a.nivel > coalesce(s.nivel, 'normal')
        and (a.nivel >= 'alerta' or a.pessoas_em_nivel >= 1000)
        and not exists (select 1 from public_events e
                        where e.ibge_code = a.ibge_code and e.tipo = 'nivel_subiu'
                          and e.nivel >= a.nivel and e.criado_em > now() - interval '6 hours');

    -- Grupos: mais de 3 do mesmo estado no mesmo nível
    insert into public_events (tipo, uf, nivel, titulo, resumo, detalhe)
    select 'nivel_subiu_grupo', g.uf, g.nivel,
           g.qtd || ' municípios de ' || g.uf || ' entraram em ' || level_label(g.nivel),
           to_char(g.pessoas, 'FM999G999G999') || ' pessoas em setores de risco nesses municípios',
           jsonb_build_object('municipios', g.lista, 'pessoas', g.pessoas)
    from (select uf, nivel, count(*) as qtd, sum(pessoas_em_nivel) as pessoas,
                 jsonb_agg(jsonb_build_object('slug', slug, 'nome', nome) order by pessoas_em_nivel desc) as lista
          from _sobe group by uf, nivel having count(*) > 3) g;
    get diagnostics k = row_count; n := n + k;

    insert into public_events (tipo, ibge_code, uf, nivel, titulo, resumo, detalhe)
    select 'nivel_subiu', s.ibge_code, s.uf, s.nivel,
           s.nome || ' (' || s.uf || ') entrou em ' || level_label(s.nivel),
           to_char(s.pessoas_em_nivel, 'FM999G999G999') || ' pessoas em ' || s.setores_em_nivel
             || case when s.setores_em_nivel = 1 then ' setor de risco' else ' setores de risco' end
             || case when s.severidade_externa >= s.nivel then ' · aviso oficial em vigor'
                     when s.chuva_72h is not null then ' · ' || round(s.chuva_72h::numeric) || ' mm em 72 h'
                     else '' end,
           jsonb_build_object('pessoas', s.pessoas_em_nivel, 'setores', s.setores_em_nivel, 'chuva_72h', s.chuva_72h)
    from _sobe s
    where (s.uf, s.nivel) not in (select uf, nivel from _sobe group by uf, nivel having count(*) > 3);
    get diagnostics k = row_count; n := n + k;

    -- Volta ao normal (só quem estava em alerta ou acima)
    insert into public_events (tipo, ibge_code, uf, nivel, titulo, resumo)
    select 'nivel_normalizou', s.ibge_code, m.uf, 'normal',
           m.nome || ' (' || m.uf || ') voltou ao normal',
           'Estava em ' || level_label(s.nivel)
    from municipality_level_state s
    join _agora a using (ibge_code)
    join municipalities m using (ibge_code)
    where s.nivel >= 'alerta' and a.nivel = 'normal';
    get diagnostics k = row_count; n := n + k;
  end if;

  insert into municipality_level_state (ibge_code, nivel, pessoas_em_nivel, atualizado_em)
  select ibge_code, nivel, pessoas_em_nivel, now() from _agora
  on conflict (ibge_code) do update
    set nivel = excluded.nivel, pessoas_em_nivel = excluded.pessoas_em_nivel, atualizado_em = now()
    where municipality_level_state.nivel is distinct from excluded.nivel
       or municipality_level_state.pessoas_em_nivel is distinct from excluded.pessoas_em_nivel;

  -- Aviso novo do INMET (perigo ou grande perigo), um evento por aviso
  insert into public_events (tipo, uf, nivel, titulo, resumo, detalhe)
  select 'aviso_novo',
         case when cardinality(ufs) = 1 then ufs[1] end,
         a.severidade,
         coalesce(a.evento, 'Aviso meteorológico') || ': aviso de '
           || case a.severidade when 'alerta_maximo' then 'grande perigo' else 'perigo' end || ' do INMET',
         cardinality(a.ibge_codes) || ' municípios'
           || case when cardinality(ufs) between 1 and 4 then ' em ' || array_to_string(ufs, ', ') else '' end
           || case when a.fim is not null then ' · até ' || to_char(a.fim at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') else '' end,
         jsonb_build_object('alert_id', a.id, 'municipios', cardinality(a.ibge_codes), 'ufs', to_jsonb(ufs))
  from (select a.*, array(select distinct m.uf from municipalities m where m.ibge_code = any (a.ibge_codes) order by 1) as ufs
        from external_alerts a
        where a.severidade >= 'alerta' and (a.fim is null or a.fim > now())
          and a.received_at > now() - interval '1 day') a
  where not primeira
    and not exists (select 1 from public_events e where e.tipo = 'aviso_novo' and e.detalhe ->> 'alert_id' = a.id::text);
  get diagnostics k = row_count; n := n + k;

  -- Chuva extrema: maior estação confiável do município passou do limiar de alerta em 1 h ou 24 h
  insert into public_events (tipo, ibge_code, uf, nivel, titulo, resumo, detalhe)
  select 'chuva_extrema', c.ibge_code, m.uf, rain_level(c.chuva_1h, c.chuva_24h, null),
         'Chuva forte em ' || m.nome || ' (' || m.uf || ')',
         case when c.chuva_1h >= 40 then round(c.chuva_1h::numeric) || ' mm em 1 h'
              else round(c.chuva_24h::numeric) || ' mm em 24 h' end || ' na estação ' || coalesce(c.nome, c.codigo),
         jsonb_build_object('station_id', c.station_id, 'chuva_1h', c.chuva_1h, 'chuva_24h', c.chuva_24h)
  from (select distinct on (ibge_code) * from station_rain_public
        where not suspeita and ibge_code is not null and ts > now() - interval '3 hours'
          and (chuva_1h >= 40 or chuva_24h >= 80)
        order by ibge_code, chuva_24h desc nulls last) c
  join municipalities m using (ibge_code)
  where not primeira
    and not exists (select 1 from public_events e where e.tipo = 'chuva_extrema' and e.ibge_code = c.ibge_code
                      and e.criado_em > now() - interval '12 hours');
  get diagnostics k = row_count; n := n + k;

  delete from public_events where criado_em < now() - interval '7 days';
  return n;
end $$;

-- Leitura pública do feed
create or replace function recent_events(p_limit int default 8, p_uf text default null, p_horas int default 48)
returns jsonb language sql stable set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'tipo', e.tipo, 'nivel', e.nivel, 'titulo', e.titulo, 'resumo', e.resumo,
           'uf', e.uf, 'slug', m.slug, 'detalhe', e.detalhe, 'em', e.criado_em)
         order by e.criado_em desc, e.id desc), '[]')
  from (select * from public_events
        where criado_em > now() - make_interval(hours => least(greatest(p_horas, 1), 168))
          and (p_uf is null or uf = upper(p_uf)
               or (tipo = 'aviso_novo' and detalhe -> 'ufs' ? upper(p_uf)))
        order by criado_em desc, id desc
        limit least(greatest(p_limit, 1), 200)) e
  left join municipalities m on m.ibge_code = e.ibge_code
$$;

revoke execute on function record_public_events() from public, anon, authenticated;
grant execute on function recent_events(int, text, int), level_label(alert_level) to anon, authenticated;
