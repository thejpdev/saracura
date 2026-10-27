-- Teste de fumaça das migrations: dados mínimos, funções de estado e RLS.
-- Roda num Postgres local depois de 00_supabase_shim.sql + migrations. Falha com exceção se algo quebrar.

-- Privilégios padrão que o Supabase concede aos papéis da API
grant usage on schema public, extensions to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Dados de exemplo (Petrópolis-RJ, coordenadas aproximadas)
-- ---------------------------------------------------------------------------
insert into municipalities (ibge_code, nome, uf, slug, populacao_2022, geom) values
  ('3303906', 'Petrópolis', 'RJ', 'petropolis-rj', 278881,
   st_multi(st_makeenvelope(-43.30, -22.60, -43.05, -22.35, 4326)));

insert into risk_areas (id, ibge_code, origem, origem_id, grau, pessoas, domicilios, data_referencia, geom) values
  ('00000000-0000-0000-0000-0000000000a1', '3303906', 'sgb', 'fid-1', 'muito_alto', 320, 80, '2022-03-01',
   st_multi(st_buffer(st_setsrid(st_point(-43.18, -22.51), 4326), 0.004))),
  ('00000000-0000-0000-0000-0000000000a2', '3303906', 'sgb', 'fid-2', 'medio', 40, 10, '2014-06-01',
   st_multi(st_buffer(st_setsrid(st_point(-43.10, -22.45), 4326), 0.004)));

insert into exposed_assets (ibge_code, tipo, nome, origem, origem_id, geom) values
  ('3303906', 'escola', 'Escola Municipal Exemplo', 'inep', 'e1', st_setsrid(st_point(-43.1801, -22.5101), 4326));

insert into data_sources (id, slug, nome, provedor, kind, target, endpoint, mapping, interval_seconds) values
  ('00000000-0000-0000-0000-0000000000f1', 'teste-cemaden', 'Teste', 'cemaden', 'rest_json', 'observations',
   'https://exemplo/{uf}', '{}', 600);

insert into stations (id, provedor, codigo, nome, ibge_code, geom, geom_precisao) values
  ('00000000-0000-0000-0000-0000000000b1', 'cemaden', '330390601', 'Pluviômetro Centro', '3303906',
   st_setsrid(st_point(-43.182, -22.512), 4326), 'exata'),
  ('00000000-0000-0000-0000-0000000000b2', 'ana', '58974000', 'Rio Exemplo', '3303906',
   st_setsrid(st_point(-43.17, -22.50), 4326), 'exata');

-- CEMADEN manda acumulado pronto; ANA manda leitura bruta a cada 15 min
insert into observations (station_id, variavel, ts, valor) values
  ('00000000-0000-0000-0000-0000000000b1', 'chuva_acum_1h',  now() - interval '10 minutes', 12.4),
  ('00000000-0000-0000-0000-0000000000b1', 'chuva_acum_24h', now() - interval '10 minutes', 65.0),
  ('00000000-0000-0000-0000-0000000000b1', 'chuva_acum_72h', now() - interval '10 minutes', 92.0);
insert into observations (station_id, variavel, ts, valor)
  select '00000000-0000-0000-0000-0000000000b2', 'chuva_mm', g, 1.5
  from generate_series(now() - interval '5 hours', now() - interval '5 minutes', interval '15 minutes') g;

insert into external_alerts (provedor, codigo_externo, evento, severidade, inicio, fim, ibge_codes, geom) values
  ('inmet', 'urn:oid:teste.1', 'Acumulado de chuva', 'alerta', now() - interval '1 hour', now() + interval '1 day',
   '{3303906}', st_multi(st_makeenvelope(-43.25, -22.55, -43.15, -22.48, 4326)));

insert into source_runs (source_id, status, records, newest_ts)
  values ('00000000-0000-0000-0000-0000000000f1', 'ok', 3, now() - interval '10 minutes');

-- ---------------------------------------------------------------------------
-- Funções de estado
-- ---------------------------------------------------------------------------
do $$
declare
  m area_metrics_now;
  e record;
  snap jsonb;
begin
  perform refresh_station_latest();
  if (select count(*) from station_latest) <> 4 then
    raise exception 'station_latest esperado 4 linhas, veio %', (select count(*) from station_latest);
  end if;

  if (select round(chuva_1h::numeric, 1) from station_rain_now where provedor = 'ana') <> 4.5 then
    raise exception 'chuva_1h da ANA deveria somar 3 leituras de 1,5 mm (-45, -30, -15 min)';
  end if;

  if refresh_area_metrics('3303906') <> 2 then raise exception 'refresh_area_metrics deveria cobrir 2 áreas'; end if;

  select * into m from area_metrics_now where risk_area_id = '00000000-0000-0000-0000-0000000000a1';
  if m.estacoes_usadas <> 2 or m.chuva_72h is null or m.severidade_externa <> 'alerta' then
    raise exception 'métricas da área a1 inesperadas: %', row_to_json(m);
  end if;
  -- a área a2 fica a ~10 km do aviso: não deve estar sob aviso
  if (select severidade_externa from area_metrics_now where risk_area_id = '00000000-0000-0000-0000-0000000000a2') <> 'normal' then
    raise exception 'área a2 não deveria estar sob aviso';
  end if;

  select * into e from exposure_of_area('00000000-0000-0000-0000-0000000000a1');
  if e.pessoas <> 320 or e.escolas <> 1 then raise exception 'exposição inesperada: %', row_to_json(e); end if;

  if (select count(*) from areas_hit_by_alert((select id from external_alerts limit 1))) <> 1 then
    raise exception 'areas_hit_by_alert deveria retornar 1 área';
  end if;

  snap := municipality_snapshot('3303906');
  if (snap -> 'sob_aviso' ->> 'pessoas')::int <> 320 or (snap -> 'areas' ->> 'total')::int <> 2 then
    raise exception 'snapshot inesperado: %', snap;
  end if;

  if rollup_hourly(now() - interval '1 day', now() + interval '1 hour') < 1 then
    raise exception 'rollup_hourly não agregou nada';
  end if;
  raise notice 'funções de estado: ok';
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c001', 'coord@exemplo.gov.br'),
  ('00000000-0000-0000-0000-00000000c002', 'outra@exemplo.gov.br');
insert into organizations (id, nome, kind, slug) values
  ('00000000-0000-0000-0000-00000000d001', 'Defesa Civil de Petrópolis', 'prefeitura', 'dc-petropolis'),
  ('00000000-0000-0000-0000-00000000d002', 'Outra Prefeitura', 'prefeitura', 'outra');
insert into memberships (org_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001', 'coordenador'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c002', 'leitura');
insert into risk_areas (org_id, ibge_code, origem, grau, geom) values
  ('00000000-0000-0000-0000-00000000d001', '3303906', 'propria', 'alto',
   st_multi(st_buffer(st_setsrid(st_point(-43.20, -22.52), 4326), 0.002)));

-- Anônimo: vê base pública e o resumo do município, não vê área própria do cliente nem organizações
set role anon;
do $$ begin
  if (select count(*) from risk_areas) <> 2 then raise exception 'anon deveria ver só as 2 áreas públicas'; end if;
  if (select count(*) from organizations) <> 0 then raise exception 'anon não deveria ver organizações'; end if;
  if jsonb_array_length(municipality_snapshot('3303906') -> 'frescor') <> 1 then
    raise exception 'anon deveria ver o frescor das fontes públicas';
  end if;
end $$;
reset role;

-- Coordenador da org 1: vê a área própria e pode criar regra
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$ begin
  if (select count(*) from risk_areas) <> 3 then raise exception 'coordenador deveria ver 3 áreas'; end if;
  insert into rules (org_id, nome, condicao, nivel) values
    ('00000000-0000-0000-0000-00000000d001', '72h alto', '{"all": []}', 'alerta');
end $$;

-- Usuário de outra org: não vê área própria da org 1 nem consegue escrever nela
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
do $$ begin
  if (select count(*) from risk_areas) <> 2 then raise exception 'outra org não deveria ver área própria da org 1'; end if;
  if (select count(*) from rules) <> 0 then raise exception 'outra org não deveria ver regras da org 1'; end if;
  begin
    insert into rules (org_id, nome, condicao, nivel) values
      ('00000000-0000-0000-0000-00000000d001', 'invasão', '{}', 'alerta');
    raise exception 'insert indevido passou';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin
  if (select count(*) from audit_log where entidade = 'rules') <> 1 then
    raise exception 'auditoria deveria registrar a regra criada';
  end if;
  raise notice 'RLS e auditoria: ok';
end $$;

-- ---------------------------------------------------------------------------
-- Painel público (migration 11): nível por chuva, resumos e busca, como anônimo
-- ---------------------------------------------------------------------------
do $$ begin
  if rain_level(25, null, null) <> 'atencao' or rain_level(null, 85, null) <> 'alerta'
     or rain_level(null, null, 200) <> 'alerta_maximo' or rain_level(null, null, null) <> 'normal' then
    raise exception 'rain_level fora dos limiares de referência';
  end if;
  -- a1: aviso em alerta e ~90 mm em 72 h no pluviômetro vizinho (atenção pela chuva); vale o maior
  perform refresh_area_metrics();
  if (select (nivel_chuva, nivel)::text from area_metrics_now
      where risk_area_id = '00000000-0000-0000-0000-0000000000a1') <> '(atencao,alerta)' then
    raise exception 'a1 deveria ter atenção pela chuva e alerta pelo aviso';
  end if;
  -- a2: fora do aviso, só a régua da ANA no raio (30 mm): normal
  if (select nivel from area_metrics_now where risk_area_id = '00000000-0000-0000-0000-0000000000a2') <> 'normal' then
    raise exception 'a2 deveria ficar normal';
  end if;
end $$;

set role anon;
do $$
declare s jsonb; n jsonb; d jsonb;
begin
  s := municipality_snapshot('3303906');
  if (s -> 'chuva' ->> 'max_24h')::numeric <> 65 or s ->> 'nivel' <> 'alerta' or (s -> 'em_nivel' ->> 'areas')::int <> 1 then
    raise exception 'snapshot v2 inesperado: %', s;
  end if;
  if jsonb_array_length(search_municipalities('petro')) <> 1 or jsonb_array_length(search_municipalities('p')) <> 0 then
    raise exception 'busca inesperada: %', search_municipalities('petro');
  end if;
  n := national_overview();
  if (n -> 'totais' ->> 'setores')::int <> 2 or (n -> 'totais' ->> 'avisos_vigentes')::int <> 1
     or jsonb_array_length(n -> 'ranking') <> 1 or jsonb_array_length(n -> 'pontos') <> 1 then
    raise exception 'national_overview inesperado: %', n;
  end if;
  d := risk_area_detail('00000000-0000-0000-0000-0000000000a1');
  if d ->> 'nivel' <> 'alerta' or jsonb_array_length(d -> 'estacoes') <> 2 or jsonb_array_length(d -> 'avisos') <> 1 then
    raise exception 'risk_area_detail inesperado: %', d;
  end if;
  if jsonb_array_length(municipality_stations('3303906')) <> 2 then
    raise exception 'municipality_stations deveria listar 2 estações';
  end if;
  if jsonb_array_length(sources_status()) <> 1 then raise exception 'sources_status deveria ter 1 fonte'; end if;
  raise notice 'painel público: ok';
end $$;
reset role;

-- Checagem espacial (migration 12): estação com 300 mm e duas vizinhas secas fica em verificação
insert into stations (id, provedor, codigo, nome, ibge_code, geom, geom_precisao) values
  ('00000000-0000-0000-0000-0000000000e1', 'cemaden', 'x1', 'Defeituosa', '3303906', st_setsrid(st_point(-43.06, -22.40), 4326), 'exata'),
  ('00000000-0000-0000-0000-0000000000e2', 'cemaden', 'x2', 'Vizinha 1',  '3303906', st_setsrid(st_point(-43.07, -22.41), 4326), 'exata'),
  ('00000000-0000-0000-0000-0000000000e3', 'cemaden', 'x3', 'Vizinha 2',  '3303906', st_setsrid(st_point(-43.05, -22.39), 4326), 'exata');
insert into observations (station_id, variavel, ts, valor) values
  ('00000000-0000-0000-0000-0000000000e1', 'chuva_acum_24h', now() - interval '10 minutes', 300),
  ('00000000-0000-0000-0000-0000000000e2', 'chuva_acum_24h', now() - interval '10 minutes', 4),
  ('00000000-0000-0000-0000-0000000000e3', 'chuva_acum_24h', now() - interval '10 minutes', 6);
do $$ begin
  perform refresh_station_latest();
  if not (select suspeita from station_rain_checked where station_id = '00000000-0000-0000-0000-0000000000e1')
     or (select bool_or(suspeita) from station_rain_checked where station_id <> '00000000-0000-0000-0000-0000000000e1') then
    raise exception 'checagem espacial: só a estação defeituosa deveria ficar em verificação';
  end if;
  if (municipality_snapshot('3303906') -> 'chuva' ->> 'max_24h')::numeric <> 65 then
    raise exception 'valor em verificação não pode entrar no máximo do município';
  end if;
  raise notice 'checagem espacial: ok';
end $$;

-- ---------------------------------------------------------------------------
-- Área logada, fase 1 (migration 14): clientes, visão do cliente, equipe e detalhamento da home
-- ---------------------------------------------------------------------------
insert into org_municipalities (org_id, ibge_code) values ('00000000-0000-0000-0000-00000000d001', '3303906');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000c003', 'admin@exemplo.gov.br');
insert into memberships (org_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c003', 'admin');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare o jsonb;
begin
  if jsonb_array_length(my_orgs()) <> 1 or my_orgs() -> 0 ->> 'role' <> 'coordenador' then
    raise exception 'my_orgs inesperado: %', my_orgs();
  end if;
  o := org_overview('00000000-0000-0000-0000-00000000d001');
  if jsonb_array_length(o -> 'municipios') <> 1 or (o -> 'municipios' -> 0 ->> 'setores')::int <> 3
     or o -> 'municipios' -> 0 ->> 'nivel' <> 'alerta' or (o ->> 'membros')::int <> 2 then
    raise exception 'org_overview inesperado: %', o;
  end if;
  if org_overview('00000000-0000-0000-0000-00000000d002') is not null
     or org_members('00000000-0000-0000-0000-00000000d002') is not null then
    raise exception 'não-membro não pode ver outro cliente';
  end if;
  if jsonb_array_length(org_members('00000000-0000-0000-0000-00000000d001')) <> 2 then
    raise exception 'org_members deveria listar 2 pessoas';
  end if;
  begin
    insert into memberships (org_id, user_id, role) values
      ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c002', 'leitura');
    raise exception 'coordenador não pode convidar';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Admin: promove o coordenador; tirar o último admin é recusado
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c003', false);
do $$ begin
  update memberships set role = 'admin'
   where org_id = '00000000-0000-0000-0000-00000000d001' and user_id = '00000000-0000-0000-0000-00000000c001';
  update memberships set role = 'tecnico'
   where org_id = '00000000-0000-0000-0000-00000000d001' and user_id = '00000000-0000-0000-0000-00000000c003';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$ begin
  begin
    delete from memberships
     where org_id = '00000000-0000-0000-0000-00000000d001' and user_id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'remover o último admin deveria falhar';
  exception when raise_exception then
    if sqlerrm not like 'O cliente precisa%' then raise; end if;
  end;
end $$;
reset role;

set role anon;
do $$
declare b jsonb; u jsonb;
begin
  b := national_breakdown();
  if (select (x ->> 'setores')::int from jsonb_array_elements(b -> 'por_uf') x where x ->> 'uf' = 'RJ') <> 2
     or jsonb_array_length(b -> 'por_tipologia') < 1 or (b -> 'cobertura' ->> 'setores')::int <> 2 then
    raise exception 'national_breakdown inesperado: %', b;
  end if;
  u := uf_overview('rj');
  if jsonb_array_length(u -> 'municipios') <> 1 or (u -> 'totais' ->> 'setores')::int <> 2 then
    raise exception 'uf_overview inesperado: %', u;
  end if;
  if uf_overview('XX') is not null then raise exception 'UF inexistente deveria ser nulo'; end if;
end $$;
reset role;

do $$ begin
  if user_id_by_email(' ADMIN@exemplo.gov.br') <> '00000000-0000-0000-0000-00000000c003' then
    raise exception 'user_id_by_email deveria achar o e-mail sem diferenciar maiúsculas';
  end if;
  raise notice 'área logada fase 1: ok';
end $$;

-- ---------------------------------------------------------------------------
-- "Acontecendo agora" (migration 15)
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  perform refresh_area_metrics();
  n := record_public_events();
  if n <> 0 or (select count(*) from municipality_level_state) <> 1 then
    raise exception 'primeira execução deveria só gravar o estado (eventos: %)', n;
  end if;
  -- Petrópolis estava normal e agora está em alerta (aviso): sobe de nível; o aviso de perigo também entra
  update municipality_level_state set nivel = 'normal' where ibge_code = '3303906';
  n := record_public_events();
  if n <> 2 or not exists (select 1 from public_events where tipo = 'nivel_subiu' and nivel = 'alerta')
     or not exists (select 1 from public_events where tipo = 'aviso_novo') then
    raise exception 'deveria gerar subida de nível e aviso novo (eventos: %)', n;
  end if;
  -- Rodar de novo não repete nada
  update municipality_level_state set nivel = 'normal' where ibge_code = '3303906';
  if record_public_events() <> 0 then raise exception 'eventos repetidos dentro da janela de 6 h'; end if;
  -- Volta ao normal depois de alerta
  update municipality_level_state set nivel = 'alerta' where ibge_code = '3303906';
  update area_metrics_now set nivel = 'normal';
  n := record_public_events();
  if n <> 1 or not exists (select 1 from public_events where tipo = 'nivel_normalizou') then
    raise exception 'deveria registrar a volta ao normal (eventos: %, %)', n,
      (select jsonb_agg(to_jsonb(e) - 'detalhe') from public_events e);
  end if;
end $$;

set role anon;
do $$ begin
  if jsonb_array_length(recent_events()) <> 3 or jsonb_array_length(recent_events(8, 'rj')) <> 3
     or jsonb_array_length(recent_events(8, 'sp')) <> 0 then
    raise exception 'recent_events inesperado: %', recent_events();
  end if;
  if recent_events() -> 0 ->> 'tipo' <> 'nivel_normalizou' then raise exception 'feed deveria vir do mais novo'; end if;
  raise notice 'acontecendo agora: ok';
end $$;
reset role;
