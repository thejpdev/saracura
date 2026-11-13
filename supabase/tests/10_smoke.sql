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

select private.atualizar_brasil();  -- o worker faz isto no fim de cada rodada (migration 36)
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

select private.atualizar_brasil();  -- o worker faz isto no fim de cada rodada (migration 36)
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

-- ---------------------------------------------------------------------------
-- Alertas por setor, ocorrências e plano (migration 16)
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  perform refresh_area_metrics();
  n := evaluate_org_levels();
  if n <> 0 or (select count(*) from org_area_level) <> 3 then
    raise exception 'primeira avaliação deveria só gravar o nível dos 3 setores do cliente (%)', (select count(*) from org_area_level);
  end if;
end $$;

-- Admin (c001) cadastra contato e plano
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$ begin
  perform save_contact('00000000-0000-0000-0000-00000000d001', null, 'Coordenação', 'Coord@Exemplo.gov.br', null, '{alerta,alerta_maximo}');
  perform save_plan('00000000-0000-0000-0000-00000000d001', 'atencao', '{"Avisar a equipe de plantão"}');
  perform save_plan('00000000-0000-0000-0000-00000000d001', 'alerta', '{"Abrir o abrigo da escola","Acionar a sirene","abrir o abrigo da escola",""}');
  if jsonb_array_length(org_plan('00000000-0000-0000-0000-00000000d001') -> 'niveis' -> 1 -> 'itens') <> 2 then
    raise exception 'plano deveria ignorar linha vazia e item repetido';
  end if;
  begin
    perform save_alert_settings('00000000-0000-0000-0000-00000000d001',
      '[{"perfil":"padrao","nivel":"atencao","chuva_24h":50},{"perfil":"padrao","nivel":"alerta","chuva_24h":40}]', true, 'alerta');
    raise exception 'limiar invertido deveria ser recusado';
  exception when raise_exception then
    if sqlerrm not like 'Em setores em geral%' then raise; end if;
  end;
end $$;
reset role;

-- Petrópolis estava normal para o cliente e o aviso a põe em alerta: evento, ocorrência com checklist e e-mail
do $$
declare n int; i incidents;
begin
  update org_area_level set nivel = 'normal';
  n := evaluate_org_levels();
  select * into i from incidents where aberta_por is null;
  if n <> 2 or i.nivel <> 'alerta' or (select count(*) from incident_actions where incident_id = i.id) <> 3 then
    raise exception 'deveria abrir ocorrência em alerta com 3 ações (eventos: %, ocorrência: %)', n, to_jsonb(i);
  end if;
  if (select count(*) from notifications where template = 'nivel_subiu' and destino = 'coord@exemplo.gov.br') <> 1 then
    raise exception 'deveria pôr 1 e-mail na fila';
  end if;
  n := evaluate_org_levels();
  if n <> 0 then raise exception 'sem mudança não gera evento'; end if;
end $$;

-- Desligar o aviso oficial: cai para atenção pela chuva, a ocorrência acompanha e não manda e-mail
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare s jsonb; o jsonb; d jsonb; inc uuid;
begin
  s := save_alert_settings('00000000-0000-0000-0000-00000000d001',
         (select jsonb_agg(to_jsonb(r) || '{"perfil":"padrao"}') from reference_thresholds() r), false, 'alerta');
  if (s ->> 'usar_aviso_oficial')::boolean or not (s ->> 'personalizado')::boolean then
    raise exception 'configuração não salvou: %', s;
  end if;
  o := org_overview('00000000-0000-0000-0000-00000000d001');
  if o -> 'municipios' -> 0 ->> 'nivel' <> 'atencao' or jsonb_array_length(o -> 'ocorrencias') <> 1
     or o -> 'eventos' -> 0 ->> 'tipo' <> 'nivel_desceu' then
    raise exception 'org_overview depois de desligar o aviso: %', o;
  end if;
  inc := (o -> 'ocorrencias' -> 0 ->> 'id')::uuid;
  perform add_incident_note(inc, 'Equipe no local');
  d := incident_detail(inc);
  if d ->> 'nivel' <> 'atencao' or jsonb_array_length(d -> 'acoes') <> 3 or d -> 'eventos' -> 0 ->> 'tipo' <> 'nota' then
    raise exception 'incident_detail inesperado: %', d;
  end if;
  if (select count(*) from notifications) <> 1 then raise exception 'descer para atenção não manda e-mail'; end if;
end $$;

-- Técnico (c003) marca ação; leitura de outra org não vê nada
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c003', false);
do $$
declare a uuid := (select a.id from incident_actions a order by a.texto limit 1);
begin
  perform set_incident_action(a, 'feito');
  begin
    perform update_incident((select incident_id from incident_actions where id = a), 'encerrada', null);
    raise exception 'técnico não pode encerrar';
  exception when raise_exception then
    if sqlerrm not like 'Só admin%' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
do $$ begin
  if incident_detail((select id from incidents limit 1)) is not null
     or org_contacts('00000000-0000-0000-0000-00000000d001') is not null then
    raise exception 'outra org não pode ver ocorrência nem contatos';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare inc uuid := (select id from incidents limit 1);
begin
  perform update_incident(inc, 'encerrada', null, 'Chuva passou');
  if (select status from incidents where id = inc) <> 'encerrada'
     or (incident_detail(inc) -> 'acoes' -> 0 ->> 'status') is null
     or not exists (select 1 from org_events where tipo = 'ocorrencia_encerrada') then
    raise exception 'encerrar ocorrência falhou';
  end if;
  if open_incident('00000000-0000-0000-0000-00000000d001', '3303906', 'Deslizamento na rua X', 'alerta') is null then
    raise exception 'abrir ocorrência à mão falhou';
  end if;
  raise notice 'alertas, ocorrências e plano: ok';
end $$;
reset role;

-- Migration 17: séries dos gráficos
insert into municipalities (ibge_code, nome, uf, slug, geom) values
  ('4321600', 'Tramandaí', 'RS', 'tramandai-rs', st_multi(st_makeenvelope(-50.25, -30.05, -50.10, -29.90, 4326)));
insert into stations (id, provedor, codigo, nome, ibge_code, geom) values
  ('00000000-0000-0000-0000-00000000e001', 'cemaden', 'graf-1', 'Gráfico', '4321600',
   st_setsrid(st_makepoint(-50.13, -29.98), 4326));
insert into obs_hourly (station_id, variavel, hora, soma, minimo, maximo, ultimo, n) values
  ('00000000-0000-0000-0000-00000000e001', 'chuva_acum_1h',  date_trunc('hour', now()) - interval '2 hours', null, 0, 12, 12, 6),
  ('00000000-0000-0000-0000-00000000e001', 'chuva_acum_24h', date_trunc('hour', now()) - interval '1 hour', null, 0, 30, 30, 6);
set role anon;
do $$
declare r jsonb := rain_history(p_ibge => '4321600');
declare p jsonb := r -> 'pontos';
begin
  if jsonb_array_length(p) <> 72 then raise exception 'série de 72 h: % pontos', jsonb_array_length(p); end if;
  -- hora com o acumulado de 1 h, hora em que só veio outra janela (0 mm) e hora sem leitura (vazia)
  if (p -> 69 ->> 'mm')::numeric <> 12 or (p -> 70 ->> 'mm')::numeric <> 0 or (p -> 71 ->> 'mm') is not null then
    raise exception 'série de chuva errada: %', p -> 69 || (p -> 70) || (p -> 71);
  end if;
  if (rain_history(p_ibge => '4321600', p_resolucao => 'dia') -> 'pontos') is null
     or jsonb_typeof(sources_runs_24h()) <> 'object' then
    raise exception 'gráficos por dia ou das fontes falharam';
  end if;
  raise notice 'gráficos: ok';
end $$;
reset role;

-- Migration 18: chuva zero do CEMADEN e fotos nas ocorrências
insert into stations (id, provedor, codigo, nome, ibge_code, geom, ultima_leitura) values
  ('00000000-0000-0000-0000-00000000e002', 'cemaden', 'zero-1', 'Parou de chover', '4321600',
   st_setsrid(st_makepoint(-50.14, -29.97), 4326), now() - interval '10 minutes'),
  ('00000000-0000-0000-0000-00000000e003', 'cemaden', 'zero-2', 'Seca', '4321600',
   st_setsrid(st_makepoint(-50.15, -29.96), 4326), now() - interval '5 minutes');
insert into station_latest (station_id, variavel, ts, valor) values
  ('00000000-0000-0000-0000-00000000e002', 'chuva_acum_1h',  now() - interval '2 hours', 5),
  ('00000000-0000-0000-0000-00000000e002', 'chuva_acum_96h', now() - interval '10 minutes', 20);
-- a chuva por estação é guardada a cada rodada do worker (migration 32)
select private.atualizar_chuva_atual();
do $$
declare a station_rain_now; b station_rain_now;
begin
  select * into a from station_rain_now where station_id = '00000000-0000-0000-0000-00000000e002';
  select * into b from station_rain_now where station_id = '00000000-0000-0000-0000-00000000e003';
  -- o 1 h de 2 h atrás não vale mais: a leitura mais nova não trouxe a janela de 1 h
  if a.chuva_1h <> 0 or a.chuva_24h <> 0 or a.chuva_96h <> 20 then raise exception 'estação que parou: %', to_jsonb(a); end if;
  if b.station_id is null or b.chuva_1h <> 0 or b.chuva_96h <> 0 then raise exception 'estação seca: %', to_jsonb(b); end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c003', false);
do $$
declare inc incidents; f uuid; pasta text;
begin
  select * into inc from incidents where status <> 'encerrada' limit 1;
  pasta := inc.org_id || '/' || inc.id || '/';
  -- técnico envia para a pasta da própria org; o Storage recusa a pasta de outra
  insert into storage.objects (bucket_id, name) values ('ocorrencias', pasta || 'a.jpg');
  begin
    insert into storage.objects (bucket_id, name) values ('ocorrencias', '00000000-0000-0000-0000-00000000d999/x/b.jpg');
    raise exception 'storage aceitou pasta de outra org';
  exception when insufficient_privilege then null;
  end;
  f := add_incident_photo(inc.id, pasta || 'a.jpg', 'Barranco cedeu', (select id from incident_actions where incident_id = inc.id limit 1));
  begin
    perform add_incident_photo(inc.id, '00000000-0000-0000-0000-00000000d999/x/b.jpg');
    raise exception 'aceitou caminho de outra org';
  exception when raise_exception then
    if sqlerrm not like 'Caminho%' then raise; end if;
  end;
  if jsonb_array_length(incident_detail(inc.id) -> 'fotos') <> 1
     or incident_detail(inc.id) -> 'eventos' -> 0 ->> 'foto' <> f::text
     or not (incident_detail(inc.id) -> 'fotos' -> 0 ->> 'pode_apagar')::boolean then
    raise exception 'foto não apareceu no detalhe: %', incident_detail(inc.id) -> 'fotos';
  end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
  begin
    perform delete_incident_photo(f);
    raise exception 'outra org apagou a foto';
  exception when raise_exception then
    if sqlerrm not like 'Sem permissão%' then raise; end if;
  end;
  if exists (select 1 from storage.objects where name = pasta || 'a.jpg') then
    raise exception 'outra org vê o arquivo no storage';
  end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c003', false);
  pasta := pasta || 'a.jpg';
  if delete_incident_photo(f) is distinct from pasta then raise exception 'apagar devolveu outro caminho'; end if;
  if exists (select 1 from incident_photos where id = f) then raise exception 'técnico não apagou a própria foto'; end if;
  delete from storage.objects where name = pasta;
  if not found then raise exception 'técnico não apagou o arquivo'; end if;
  raise notice 'fotos e chuva zero: ok';
end $$;
reset role;

-- Migration 19: nível dos rios com cotas do cliente e previsão do INMET
insert into observations (station_id, variavel, ts, valor)
select '00000000-0000-0000-0000-0000000000b2', 'nivel_cm', g, 300 + 10 * extract(epoch from g - (now() - interval '30 hours')) / 3600
from generate_series(now() - interval '30 hours', now() - interval '5 minutes', interval '15 minutes') g;
select rollup_hourly(now() - interval '31 hours', now() + interval '1 hour');
insert into forecasts (ibge_code, dia, periodo, resumo, chuva) values
  ('3303906', (now() at time zone 'America/Sao_Paulo')::date, 'tarde', 'Pancadas de chuva', 'chuva'),
  ('3303906', (now() at time zone 'America/Sao_Paulo')::date - 1, 'noite', 'Ontem', 'sem');

set role anon;
do $$
declare r jsonb := river_levels('3303906') -> 0;
begin
  -- sobe 10 cm por hora: +60 em 6 h, +240 em 24 h; anônimo não vê cotas
  if (r ->> 'var_6h')::numeric not between 58 and 62 or (r ->> 'var_24h')::numeric not between 238 and 242
     or r -> 'cotas' <> 'null' or jsonb_array_length(r -> 'pontos') <> 72
     or coalesce(r -> 'pontos' -> 71 ->> 'cm', r -> 'pontos' -> 70 ->> 'cm') is null then
    raise exception 'rio errado: %', r - 'pontos';
  end if;
  if jsonb_array_length(municipality_forecast('3303906') -> 'periodos') <> 1 then
    raise exception 'previsão devia trazer só de hoje em diante: %', municipality_forecast('3303906');
  end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare r jsonb;
begin
  begin
    perform save_river_stages('00000000-0000-0000-0000-00000000d001',
      '[{"station": "00000000-0000-0000-0000-0000000000b2", "atencao": 500, "alerta": 400}]');
    raise exception 'aceitou cota de alerta abaixo da de atenção';
  exception when raise_exception then
    if sqlerrm not like 'Cada cota%' then raise; end if;
  end;
  perform save_river_stages('00000000-0000-0000-0000-00000000d001',
    '[{"station": "00000000-0000-0000-0000-0000000000b2", "atencao": 400, "alerta": 550, "alerta_maximo": 700}]');
  r := river_levels('3303906', '00000000-0000-0000-0000-00000000d001') -> 0;
  if r ->> 'nivel' <> 'alerta' or (r -> 'cotas' ->> 'alerta')::numeric <> 550 then
    raise exception 'cotas do cliente: %', r - 'pontos';
  end if;
  if (org_river_stages('00000000-0000-0000-0000-00000000d001') -> 0 ->> 'atencao')::numeric <> 400 then
    raise exception 'tela de cotas: %', org_river_stages('00000000-0000-0000-0000-00000000d001');
  end if;
  -- outra org não vê as cotas nem consegue salvar
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
  if river_levels('3303906', '00000000-0000-0000-0000-00000000d001') -> 0 -> 'cotas' <> 'null'
     or org_river_stages('00000000-0000-0000-0000-00000000d001') is not null
     or exists (select 1 from station_stages) then
    raise exception 'outra org viu as cotas';
  end if;
  begin
    perform save_river_stages('00000000-0000-0000-0000-00000000d001', '[]');
    raise exception 'outra org salvou cotas';
  exception when raise_exception then
    if sqlerrm not like 'Só admin%' then raise; end if;
  end;
  raise notice 'rios e previsão: ok';
end $$;
reset role;

-- Migration 21: locais monitorados
insert into exposed_assets (ibge_code, tipo, subtipo, nome, origem, origem_id, geom) values
  ('3303906', 'saude', 'UBS', 'UBS perto do setor', 'cnes', 'c1', st_setsrid(st_point(-43.1751, -22.51), 4326)),
  ('3303906', 'saude', 'Hospital', 'Hospital longe', 'cnes', 'c2', st_setsrid(st_point(-43.10, -22.40), 4326));
insert into org_area_level (org_id, risk_area_id, nivel, motivo, desde, atualizado_em)
values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000a1', 'alerta', '{}', now(), now())
on conflict (org_id, risk_area_id) do update set nivel = 'alerta';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare r jsonb; v uuid;
begin
  -- escola dentro do setor e UBS a ~70 m da borda contam; o hospital longe não
  r := area_places('00000000-0000-0000-0000-0000000000a1');
  if jsonb_array_length(r) <> 2 or (r -> 0 ->> 'nome') <> 'UBS perto do setor' or (r -> 0 ->> 'dentro')::boolean
     or not (r -> 1 ->> 'dentro')::boolean then
    raise exception 'locais do setor: %', r;
  end if;
  begin
    perform save_place('00000000-0000-0000-0000-00000000d001', null, 'abrigo', 'Fora', -15.2, -40.2);
    raise exception 'aceitou local fora dos municípios do cliente';
  exception when raise_exception then
    if sqlerrm not like 'Esse ponto fica em%' and sqlerrm not like 'A localização não cai%' then raise; end if;
  end;
  v := save_place('00000000-0000-0000-0000-00000000d001', null, 'abrigo', 'Ginásio', -22.5102, -43.1802, 'Ginásio', null, 200);
  if jsonb_array_length(area_places('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000d001')) <> 3
     or jsonb_array_length(area_places('00000000-0000-0000-0000-0000000000a1')) <> 2
     or (org_places('00000000-0000-0000-0000-00000000d001') -> 'proprios' -> 0 -> 'setor' ->> 'nivel') is null then
    raise exception 'local próprio: %', org_places('00000000-0000-0000-0000-00000000d001');
  end if;
  r := org_places_at_risk('00000000-0000-0000-0000-00000000d001', '3303906');
  if jsonb_array_length(r) <> 3 or r -> 0 ->> 'tipo' <> 'abrigo' or r -> 0 ->> 'nivel' <> 'alerta' then
    raise exception 'locais em risco: %', r;
  end if;
  -- outra org não vê o abrigo nem apaga
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
  if org_places_at_risk('00000000-0000-0000-0000-00000000d001', '3303906') is not null
     or jsonb_array_length(area_places('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000d001')) <> 2 then
    raise exception 'outra org viu os locais próprios';
  end if;
  begin
    perform delete_place('00000000-0000-0000-0000-00000000d001', v);
    raise exception 'outra org apagou';
  exception when raise_exception then
    if sqlerrm not like 'Só admin%' then raise; end if;
  end;
  raise notice 'locais: ok';
end $$;
reset role;

-- Migration 22: locais no mapa e busca por nome
do $$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  v := area_places('00000000-0000-0000-0000-0000000000a1');
  if v->0->>'lat' is null or v->0->>'lon' is null then raise exception 'area_places sem posição: %', v; end if;
  v := search_places('00000000-0000-0000-0000-00000000d001', 'ubs setor');
  if jsonb_array_length(v) <> 1 or v->0->>'lat' is null then raise exception 'search_places: %', v; end if;
  if jsonb_array_length(search_places('00000000-0000-0000-0000-00000000d001', 'x')) <> 0 then
    raise exception 'search_places com 1 letra';
  end if;
  -- quem não é membro não busca
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c999', true);
  if jsonb_array_length(search_places('00000000-0000-0000-0000-00000000d001', 'ubs')) <> 0 then
    raise exception 'search_places vazou para não membro';
  end if;
  raise notice 'locais no mapa: ok';
end $$;

-- Migration 23: local da equipe com setor e nível
do $$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  v := org_places('00000000-0000-0000-0000-00000000d001') -> 'proprios' -> 0;
  if v ->> 'ibge' <> '3303906' or v -> 'setor' ->> 'id' is null or v -> 'setor' ->> 'nivel' is null then
    raise exception 'org_places sem setor: %', v;
  end if;
  raise notice 'locais com setor: ok';
end $$;

-- Migration 24: estação de rio com posição só quando exata
do $$
declare r jsonb;
begin
  update stations set geom = st_setsrid(st_makepoint(-43.18, -22.51), 4326), geom_precisao = 'exata'
   where id = '00000000-0000-0000-0000-0000000000b2';
  r := river_levels('3303906') -> 0;
  if (r ->> 'lat')::numeric <> -22.51 or (r ->> 'lon')::numeric <> -43.18 then
    raise exception 'rio sem posição: %', r - 'pontos';
  end if;
  update stations set geom_precisao = 'centroide_municipio' where id = '00000000-0000-0000-0000-0000000000b2';
  if river_levels('3303906') -> 0 -> 'lat' <> 'null' then
    raise exception 'rio com posição aproximada no mapa: %', river_levels('3303906') -> 0 - 'pontos';
  end if;
  update stations set geom_precisao = 'exata' where id = '00000000-0000-0000-0000-0000000000b2';
  raise notice 'rios no mapa: ok';
end $$;

-- Migration 25: ativos de empresa (500 m, município novo entra na lista, importação)
insert into organizations (id, nome, kind, slug) values
  ('00000000-0000-0000-0000-00000000d003', 'Empresa Exemplo', 'empresa', 'empresa-exemplo');
insert into memberships (org_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000c001', 'admin');
do $$
declare v jsonb; r jsonb; ativo uuid;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  -- ~300 m da borda do setor a1: conta para ativo (500 m), não contaria para abrigo (100 m)
  ativo := save_place('00000000-0000-0000-0000-00000000d003', null, 'ativo_empresa', 'Galpão Centro', -22.51, -43.1731,
                      'Centro de distribuição');
  if not exists (select 1 from org_municipalities where org_id = '00000000-0000-0000-0000-00000000d003'
                 and ibge_code = '3303906') then
    raise exception 'empresa: município não entrou na lista';
  end if;
  v := org_places('00000000-0000-0000-0000-00000000d003');
  if not (v ->> 'empresa')::boolean or v -> 'proprios' -> 0 -> 'setor' ->> 'id' <> '00000000-0000-0000-0000-0000000000a1'
     or (v -> 'proprios' -> 0 -> 'setor' ->> 'distancia_m')::int not between 200 and 400 then
    raise exception 'ativo sem setor a 500 m: %', v -> 'proprios' -> 0;
  end if;
  if not exists (select 1 from private.places_near(array['00000000-0000-0000-0000-0000000000a1'::uuid],
                                                   '00000000-0000-0000-0000-00000000d003') p where p.id = ativo) then
    raise exception 'ativo fora de places_near';
  end if;
  -- prefeitura continua presa aos próprios municípios
  begin
    perform save_place('00000000-0000-0000-0000-00000000d001', null, 'abrigo', 'Fora', -29.98, -50.18);
    raise exception 'prefeitura cadastrou fora dos municípios';
  exception when sqlstate 'P0001' then
    -- o erro diz onde o ponto cai (migration 29)
    if sqlerrm not like 'Esse ponto fica em Tramandaí (RS)%' then raise; end if;
  end;
  -- importação: uma nova em outro município, uma repetida, uma sem número, uma fora do Brasil
  r := import_places('00000000-0000-0000-0000-00000000d003', jsonb_build_array(
         jsonb_build_object('linha', 2, 'nome', 'Loja Praia', 'lat', '-29.98', 'lon', '-50.18', 'subtipo', 'Loja'),
         jsonb_build_object('linha', 3, 'nome', 'galpão centro', 'lat', '-22.51', 'lon', '-43.1731'),
         jsonb_build_object('linha', 4, 'nome', 'Sem número', 'lat', 'abc', 'lon', '-43.1'),
         jsonb_build_object('linha', 5, 'nome', 'No mar', 'lat', '-10', 'lon', '-30')));
  if (r ->> 'criados')::int <> 1 or (r ->> 'repetidos')::int <> 1 or jsonb_array_length(r -> 'erros') <> 2 then
    raise exception 'import_places: %', r;
  end if;
  if not exists (select 1 from org_municipalities where org_id = '00000000-0000-0000-0000-00000000d003'
                 and ibge_code = '4321600') then
    raise exception 'importação: município novo não entrou';
  end if;
  -- quem só lê não importa
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', true);
  begin
    perform import_places('00000000-0000-0000-0000-00000000d003', '[{"nome":"x","lat":"-22.5","lon":"-43.1"}]');
    raise exception 'import_places sem permissão passou';
  exception when sqlstate 'P0001' then
    if sqlerrm not like 'Só admin%' then raise; end if;
  end;
  raise notice 'ativos de empresa: ok';
end $$;

-- Migration 27: aviso por e-mail quando o rio passa de uma cota
do $$
declare n int; e org_events;
begin
  delete from station_stages where org_id = '00000000-0000-0000-0000-00000000d001';
  insert into contacts (org_id, nome, email, niveis) values
    ('00000000-0000-0000-0000-00000000d001', 'Plantão rio', 'rio@exemplo.gov.br', '{alerta,alerta_maximo}');
  -- última leitura ~600 cm: com cotas acima disso, o rio está normal; primeira avaliação não avisa
  insert into station_stages (org_id, station_id, atencao_cm, alerta_cm, alerta_maximo_cm)
  values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000b2', 700, 800, 900);
  if evaluate_river_alerts() <> 0 then raise exception 'rio: primeira avaliação gerou evento'; end if;
  if (select nivel from station_stages where station_id = '00000000-0000-0000-0000-0000000000b2'
        and org_id = '00000000-0000-0000-0000-00000000d001') <> 'normal' then
    raise exception 'rio: estado não gravado';
  end if;
  -- sobe para 850 cm: alerta, evento e e-mail
  insert into observations (station_id, variavel, ts, valor)
  values ('00000000-0000-0000-0000-0000000000b2', 'nivel_cm', now() + interval '1 minute', 850);
  if evaluate_river_alerts() <> 1 then raise exception 'rio: subida sem evento'; end if;
  select * into e from org_events where tipo = 'rio_subiu' order by id desc limit 1;
  if e.nivel <> 'alerta' or e.titulo not like 'Rio em Rio Exemplo (Petrópolis) subiu para alerta%' then
    raise exception 'rio: evento errado: %', e.titulo;
  end if;
  if not exists (select 1 from notifications where event_id = e.id and destino = 'rio@exemplo.gov.br'
                 and template = 'rio_subiu' and corpo like '%cota de alerta da sua equipe é 800 cm%') then
    raise exception 'rio: e-mail não entrou na fila';
  end if;
  -- mesma faixa: nada novo
  if evaluate_river_alerts() <> 0 then raise exception 'rio: repetiu evento'; end if;
  -- volta a 500 cm: normal, e-mail de normalização para quem recebia alerta
  insert into observations (station_id, variavel, ts, valor)
  values ('00000000-0000-0000-0000-0000000000b2', 'nivel_cm', now() + interval '2 minutes', 500);
  perform evaluate_river_alerts();
  if not exists (select 1 from notifications where template = 'rio_normalizou' and destino = 'rio@exemplo.gov.br') then
    raise exception 'rio: sem e-mail de normalização';
  end if;
  -- mudar a cota zera o estado (sem e-mail na próxima avaliação)
  update station_stages set alerta_cm = 450 where station_id = '00000000-0000-0000-0000-0000000000b2'
     and org_id = '00000000-0000-0000-0000-00000000d001';
  if evaluate_river_alerts() <> 0 then raise exception 'rio: cota nova gerou evento'; end if;
  raise notice 'rios por e-mail: ok';
end $$;

-- Chuva prevista em mm (migration 28): 1 mm por hora a partir de uma rodada de 3 h atrás
do $$
declare
  j jsonb;
  amanha date := (now() at time zone 'America/Sao_Paulo')::date + 1;
  tarde numeric;
begin
  insert into rain_forecast (ibge_code, rodada, acum_mm)
  select '3303906', date_trunc('hour', now()) - interval '3 hours', array_agg(k * 3.0 order by k)
  from generate_series(0, 48) k
  on conflict (ibge_code) do update set rodada = excluded.rodada, acum_mm = excluded.acum_mm;
  insert into forecasts (ibge_code, dia, periodo, resumo, chuva)
  values ('3303906', amanha, 'tarde', 'Chuva', 'chuva')
  on conflict (ibge_code, dia, periodo) do update set chuva = 'chuva';
  set local role anon;
  j := municipality_forecast('3303906');
  reset role;
  if (j -> 'mm' ->> 'h24')::numeric not between 23.9 and 24.1 or (j -> 'mm' ->> 'h72')::numeric not between 71.9 and 72.1 then
    raise exception 'chuva prevista: totais errados: %', j -> 'mm';
  end if;
  select (p ->> 'mm')::numeric into tarde from jsonb_array_elements(j -> 'periodos') p
   where p ->> 'dia' = amanha::text and p ->> 'periodo' = 'tarde';
  if tarde <> 6 then raise exception 'chuva prevista: tarde de amanhã com % mm', tarde; end if;
  raise notice 'chuva prevista: ok';
end $$;

-- Espaço do banco (migration 30): histórico por hora só com a janela de 1 h, total por dia, retenção e
-- auditoria sem as cargas automáticas
do $$
declare
  h timestamptz := date_trunc('hour', now()) - interval '3 hours';
  n int;
  j jsonb;
begin
  insert into stations (id, provedor, codigo, nome) values ('00000000-0000-0000-0000-0000000000b3', 'cemaden', 'espaco', 'Teste espaço');
  insert into observations (station_id, variavel, ts, valor) values
    ('00000000-0000-0000-0000-0000000000b3', 'chuva_acum_24h', h + interval '10 minutes', 8),
    ('00000000-0000-0000-0000-0000000000b3', 'chuva_acum_1h',  h + interval '70 minutes', 2.5),
    ('00000000-0000-0000-0000-0000000000b3', 'chuva_acum_24h', h + interval '70 minutes', 10.5),
    ('00000000-0000-0000-0000-0000000000b3', 'chuva_acum_96h', now() - interval '30 hours', 1);
  perform rollup_hourly(h, now() + interval '1 hour');
  if exists (select 1 from obs_hourly where station_id = '00000000-0000-0000-0000-0000000000b3'
                                        and variavel <> 'chuva_acum_1h') then
    raise exception 'espaço: histórico por hora guardou janela que não é a de 1 h';
  end if;
  if (select ultimo from obs_hourly where station_id = '00000000-0000-0000-0000-0000000000b3' and hora = h) <> 0
     or (select ultimo from obs_hourly where station_id = '00000000-0000-0000-0000-0000000000b3'
                                         and hora = h + interval '1 hour') <> 2.5 then
    raise exception 'espaço: hora sem a janela de 1 h deveria ser 0 e a outra 2,5 mm';
  end if;

  perform rollup_daily((now() at time zone 'America/Sao_Paulo')::date - 1, (now() at time zone 'America/Sao_Paulo')::date);
  select sum(horas) into n from obs_daily where station_id = '00000000-0000-0000-0000-0000000000b3';
  if n <> 2 or (select sum(mm) from obs_daily where station_id = '00000000-0000-0000-0000-0000000000b3') <> 2.5 then
    raise exception 'espaço: total por dia errado (horas %)', n;
  end if;

  set local role anon;
  j := rain_history(p_ibge => '3303906', p_de => now() - interval '20 days', p_resolucao => 'hora');
  reset role;
  if j ->> 'resolucao' <> 'dia' or jsonb_array_length(j -> 'pontos') < 20 then
    raise exception 'espaço: período de 20 dias deveria sair por dia: %', j ->> 'resolucao';
  end if;

  j := private.aplicar_retencao();
  if (j ->> 'brutas_janelas')::int < 1
     or exists (select 1 from observations where variavel like 'chuva_acum_%' and ts < now() - interval '1 day') then
    raise exception 'espaço: retenção não tirou as janelas antigas: %', j;
  end if;

  -- o worker não tem usuário
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from audit_log;
  insert into exposed_assets (ibge_code, tipo, nome, origem, origem_id, geom)
  values ('3303906', 'escola', 'Escola carga', 'teste', 'espaco-1', st_setsrid(st_makepoint(-43.2, -22.5), 4326));
  if (select count(*) from audit_log) <> n then raise exception 'espaço: carga automática entrou na auditoria'; end if;
  delete from exposed_assets where origem = 'teste' and origem_id = 'espaco-1';
  raise notice 'espaço do banco: ok';
end $$;

-- Monitor da coleta (migration 31): worker parado, coleta atrasada e tudo em dia
do $$
declare
  j jsonb;
  src uuid;
begin
  delete from worker_heartbeat;
  set local role anon;
  j := system_status();
  reset role;
  if (j ->> 'ok')::boolean or j ->> 'situacao' <> 'worker_parado' then
    raise exception 'monitor: sem batida deveria ser worker_parado: %', j;
  end if;

  insert into worker_heartbeat (id, batida_em, iniciado_em, ciclos) values (1, now(), now() - interval '1 hour', 120);
  update data_sources set enabled = false;
  insert into data_sources (slug, nome, provedor, kind, target, endpoint, mapping, interval_seconds)
  values ('monitor-teste', 'Teste do monitor', 'cemaden', 'rest_json', 'observations', 'https://exemplo', '{}', 600)
  returning id into src;
  insert into source_runs (source_id, started_at, finished_at, status)
  values (src, now() - interval '45 minutes', now() - interval '45 minutes', 'ok');
  j := system_status();
  if (j ->> 'ok')::boolean or j ->> 'situacao' <> 'coleta_atrasada' or (j ->> 'minutos_sem_coleta')::int < 45 then
    raise exception 'monitor: coleta de 45 min atrás deveria estar atrasada: %', j;
  end if;

  insert into source_runs (source_id, started_at, finished_at, status) values (src, now(), now(), 'sem_mudanca');
  j := system_status();
  if not (j ->> 'ok')::boolean or j ->> 'situacao' <> 'ok' then
    raise exception 'monitor: coleta agora e batida agora deveria estar ok: %', j;
  end if;

  update worker_heartbeat set batida_em = now() - interval '11 minutes';
  if (system_status() ->> 'situacao') <> 'worker_parado' then
    raise exception 'monitor: batida de 11 min atrás deveria ser worker_parado';
  end if;

  delete from data_sources where id = src;
  update data_sources set enabled = true;
  delete from worker_heartbeat;
  raise notice 'monitor da coleta: ok';
end $$;

-- Migration 32: distâncias guardadas, chuva por estação guardada e só grava o que mudou
do $$
declare
  d double precision;
begin
  if not exists (select 1 from area_station_dist where risk_area_id = '00000000-0000-0000-0000-0000000000a1'
                                                   and station_id = '00000000-0000-0000-0000-0000000000b1') then
    raise exception 'carga: distância setor-estação não foi guardada';
  end if;
  -- estação muda de lugar: a distância é recalculada; regravar a mesma posição não mexe em nada
  select d_km into d from area_station_dist where station_id = '00000000-0000-0000-0000-0000000000b1'
                                              and risk_area_id = '00000000-0000-0000-0000-0000000000a1';
  update stations set geom = st_setsrid(st_point(-43.12, -22.47), 4326) where id = '00000000-0000-0000-0000-0000000000b1';
  if (select d_km from area_station_dist where station_id = '00000000-0000-0000-0000-0000000000b1'
                                            and risk_area_id = '00000000-0000-0000-0000-0000000000a1') = d then
    raise exception 'carga: distância não mudou com a estação';
  end if;
  update stations set geom = geom where id = '00000000-0000-0000-0000-0000000000b1';
  if not exists (select 1 from area_station_dist where station_id = '00000000-0000-0000-0000-0000000000b1') then
    raise exception 'carga: regravar a mesma posição apagou as distâncias';
  end if;
  -- não pode deixar o anon ler a tabela interna
  set local role anon;
  if exists (select 1 from area_station_dist) then raise exception 'carga: anon leu area_station_dist'; end if;
  reset role;
end $$;

do $$
declare antes tid; depois tid;
begin
  perform refresh_area_metrics();
  -- linha regravada ganha outro endereço (ctid), mesmo dentro da mesma transação
  select ctid into antes from area_metrics_now where risk_area_id = '00000000-0000-0000-0000-0000000000a2';
  perform refresh_area_metrics();
  select ctid into depois from area_metrics_now where risk_area_id = '00000000-0000-0000-0000-0000000000a2';
  if depois <> antes then raise exception 'carga: setor sem mudança foi regravado'; end if;
  if (select count(*) from area_metrics_now) = 0 then raise exception 'carga: area_metrics_now vazia'; end if;
  raise notice 'carga do banco: ok';
end $$;

do $$
begin
  -- limite de disco (migration 33): retenção roda inteira e o status informa o tamanho do banco
  perform private.aplicar_retencao();
  if (system_status() ->> 'banco_mb') is null then raise exception 'limite: system_status sem banco_mb'; end if;
  if to_regclass(format('observations_%s', to_char(now() + interval '1 month', 'YYYY_MM'))) is null then
    raise exception 'limite: partição do mês que vem não foi criada';
  end if;
  raise notice 'limite de disco: ok';
end $$;

-- Resumo por IA (migration 34): contexto da ocorrência, gravação e leitura só pelo cliente
do $$
declare inc uuid; c jsonb;
begin
  select id into inc from incidents where org_id = '00000000-0000-0000-0000-00000000d001' order by aberta_em desc limit 1;
  c := private.incident_ai_context(inc);
  if c -> 'municipio' ->> 'nome' is null or c -> 'ocorrencia' ->> 'nivel' is null
     or jsonb_typeof(c -> 'plano_pendente') <> 'array' or jsonb_typeof(c -> 'setores_em_nivel' -> 'maiores') <> 'array' then
    raise exception 'resumo IA: contexto incompleto: %', c;
  end if;
  insert into incident_summaries (incident_id, org_id, nivel, resumo, passos, modelo, contexto)
  values (inc, '00000000-0000-0000-0000-00000000d001', 'alerta', 'Chuva forte no setor.', '{"Abrir o abrigo"}', 'teste', c);
  begin
    insert into incident_summaries (incident_id, org_id, nivel, status) values (inc, '00000000-0000-0000-0000-00000000d001', 'atencao', 'ok');
    raise exception 'resumo IA: aceitou resumo ok sem texto';
  exception when check_violation then null;
  end;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare d jsonb := incident_detail((select incident_id from incident_summaries limit 1));
begin
  if d -> 'resumos_ia' -> 0 ->> 'resumo' <> 'Chuva forte no setor.' or d -> 'resumos_ia' -> 0 -> 'passos' ->> 0 <> 'Abrir o abrigo' then
    raise exception 'resumo IA: detalhe sem o resumo: %', d -> 'resumos_ia';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
do $$ begin
  if exists (select 1 from incident_summaries) then raise exception 'resumo IA: outra org leu o resumo'; end if;
end $$;
reset role;
set role anon;
do $$ begin
  if exists (select 1 from incident_summaries) then raise exception 'resumo IA: anon leu a tabela'; end if;
end $$;
reset role;
do $$ begin raise notice 'resumo por IA: ok'; end $$;

-- Botão do resumo por IA (migration 35): quem pode pedir, limite por ocorrência e por cliente, gravação só pelo site
-- o grant geral do começo deste arquivo vem depois da migration; no Supabase o revoke dela vale (refaz aqui)
revoke execute on function save_incident_summary(uuid, text, text, text[], text, jsonb, uuid) from anon, authenticated;
update incident_summaries set gerado_em = now() - interval '1 hour';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', false);
do $$
declare inc uuid := (select incident_id from incident_summaries limit 1);
begin
  begin
    perform request_incident_summary(inc);
    raise exception 'resumo IA botão: outra org pediu o resumo';
  exception when sqlstate 'P0001' then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$
declare inc uuid := (select incident_id from incident_summaries limit 1); r jsonb;
begin
  r := request_incident_summary(inc);
  if r ->> 'nivel' is null or r -> 'contexto' -> 'municipio' ->> 'nome' is null then
    raise exception 'resumo IA botão: pedido sem contexto: %', r;
  end if;
  begin
    perform request_incident_summary(inc);
    raise exception 'resumo IA botão: aceitou dois pedidos seguidos';
  exception when sqlstate 'P0001' then null;
  end;
  begin
    perform save_incident_summary(inc, 'alerta', 'falso', '{}', 'x', '{}', null);
    raise exception 'resumo IA botão: a equipe gravou um resumo direto';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
declare inc uuid := (select incident_id from incident_summaries limit 1); n int;
begin
  set local role service_role;
  perform save_incident_summary(inc, 'alerta', 'Resumo pedido.', '{"Passo"}', 'teste', '{}',
                                '00000000-0000-0000-0000-00000000c001');
  reset role;
  if (select resumo from incident_summaries where incident_id = inc and nivel = 'alerta') <> 'Resumo pedido.' then
    raise exception 'resumo IA botão: não regravou o resumo do nível';
  end if;
  select count(*) into n from incident_events where incident_id = inc and tipo = 'resumo_ia' and autor is not null;
  if n <> 1 then raise exception 'resumo IA botão: evento da linha do tempo sem autor (%)', n; end if;
  -- limite do cliente: 20 em 24 horas
  insert into incident_summary_requests (org_id, incident_id, pedido_em)
  select s.org_id, s.incident_id, now() - interval '2 hours'
  from (select * from incident_summaries where incident_id = inc limit 1) s cross join generate_series(1, 20);
  update incident_summaries set gerado_em = now() - interval '1 hour';
  update incident_summary_requests set pedido_em = now() - interval '2 hours';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$ begin
  perform request_incident_summary((select incident_id from incident_summaries limit 1));
  raise exception 'resumo IA botão: passou do limite diário';
exception when sqlstate 'P0001' then
  if sqlerrm not like '%limite de 20%' then raise; end if;
end $$;
reset role;
do $$ begin raise notice 'botão do resumo por IA: ok'; end $$;

-- Números do Brasil guardados pelo worker (migration 36)
select private.atualizar_brasil();
do $$ begin
  if (national_overview() - 'gerado_em') <> (private.calc_national_overview() - 'gerado_em')
     or (national_breakdown() - 'gerado_em') <> (private.calc_national_breakdown() - 'gerado_em') then
    raise exception 'brasil pronto: a linha guardada difere do cálculo';
  end if;
end $$;
set role anon;
do $$ begin
  perform private.atualizar_brasil();
  raise exception 'brasil pronto: anon conseguiu recalcular';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  if national_overview() -> 'totais' is null or national_breakdown() -> 'por_uf' is null then
    raise exception 'brasil pronto: anon não lê os números';
  end if;
end $$;
reset role;
do $$ begin raise notice 'números do Brasil guardados: ok'; end $$;

-- Retenção enxuta (migration 37): janelas brutas 6 h, chuva por hora 4 dias, por dia 90 dias, coletas 30 dias
do $$
declare
  st uuid := '00000000-0000-0000-0000-00000000e001';
  src uuid;
  velho bigint; ultimo_ok bigint;
  j jsonb;
begin
  insert into observations (station_id, variavel, ts, valor)
  values (st, 'chuva_acum_24h', now() - interval '7 hours', 1), (st, 'chuva_acum_24h', now() - interval '2 hours', 2);
  insert into obs_hourly (station_id, variavel, hora, soma, minimo, maximo, ultimo, n)
  values (st, 'chuva_acum_1h', date_trunc('hour', now()) - interval '5 days', null, 0, 1, 1, 1),
         (st, 'chuva_acum_1h', date_trunc('hour', now()) - interval '3 days', null, 0, 1, 1, 1)
  on conflict do nothing;
  insert into obs_daily (station_id, dia, mm, horas)
  values (st, current_date - 120, 1, 1), (st, current_date - 30, 1, 1) on conflict do nothing;

  insert into data_sources (slug, nome, provedor, kind, target, endpoint, mapping, interval_seconds)
  values ('retencao-teste', 'Teste da retenção', 'cemaden', 'rest_json', 'observations', 'https://exemplo', '{}', 600)
  returning id into src;
  -- a última coleta boa é velha e a mais nova deu erro: as duas ficam
  insert into source_runs (source_id, started_at, status) values (src, now() - interval '50 days', 'ok')
  returning id into ultimo_ok;
  insert into source_runs (source_id, started_at, status) values (src, now() - interval '45 days', 'erro')
  returning id into velho;
  insert into source_runs (source_id, started_at, status) values (src, now() - interval '40 days', 'erro');

  j := private.aplicar_retencao();

  if exists (select 1 from observations where station_id = st and variavel = 'chuva_acum_24h' and ts < now() - interval '6 hours')
     or not exists (select 1 from observations where station_id = st and variavel = 'chuva_acum_24h') then
    raise exception 'retenção 37: janelas brutas deveriam ficar 6 h: %', j;
  end if;
  if exists (select 1 from obs_hourly where station_id = st and hora < now() - interval '4 days')
     or not exists (select 1 from obs_hourly where station_id = st and hora = date_trunc('hour', now()) - interval '3 days') then
    raise exception 'retenção 37: chuva por hora deveria ficar 4 dias: %', j;
  end if;
  if exists (select 1 from obs_daily where station_id = st and dia = current_date - 120)
     or not exists (select 1 from obs_daily where station_id = st and dia = current_date - 30) then
    raise exception 'retenção 37: total por dia deveria ficar 90 dias: %', j;
  end if;
  if exists (select 1 from source_runs where id = velho)
     or (select count(*) from source_runs where source_id = src) <> 2
     or not exists (select 1 from source_runs where id = ultimo_ok) then
    raise exception 'retenção 37: coletas velhas saem, mas a última e a última boa ficam: %', j;
  end if;

  -- período de 5 dias já sai por dia (a chuva por hora só tem 4)
  if rain_history(p_ibge => '4321600', p_de => now() - interval '5 days') ->> 'resolucao' <> 'dia'
     or rain_history(p_ibge => '4321600', p_de => now() - interval '48 hours') ->> 'resolucao' <> 'hora' then
    raise exception 'retenção 37: resolução do histórico errada';
  end if;

  delete from data_sources where id = src;

  -- aviso que acabou há mais de 7 dias perde só a resposta original da fonte
  insert into external_alerts (provedor, codigo_externo, evento, severidade, inicio, fim, raw)
  values ('inmet', 'retencao-37', 'Teste', 'atencao', now() - interval '10 days', now() - interval '8 days', '{"x": 1}');
  perform private.aplicar_retencao();
  if (select raw from external_alerts where codigo_externo = 'retencao-37') is not null then
    raise exception 'retenção 37: aviso encerrado manteve a resposta original';
  end if;
  delete from external_alerts where codigo_externo = 'retencao-37';
  raise notice 'retenção enxuta: ok';
end $$;

-- Migration 38: abrigos publicados no Kit 72 h e índice ONI
insert into exposed_assets (id, org_id, ibge_code, tipo, nome, origem, geom) values
  ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-00000000d001', '3303906', 'abrigo',
   'Abrigo Escola Kit', 'propria', st_setsrid(st_point(-43.17, -22.50), 4326));
insert into enso_oni (ano, mes, trimestre, anomalia) values (2023, 12, 'NDJ', 1.96);
do $$
declare v jsonb;
begin
  -- não publicado: a página pública não mostra
  if jsonb_array_length(kit_shelters('3303906')) <> 0 then raise exception 'kit: abrigo não publicado vazou'; end if;
  -- leitura (outra org) não publica
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', true);
  begin
    perform set_kit_shelters('00000000-0000-0000-0000-00000000d001', '3303906',
                             array['00000000-0000-0000-0000-0000000000e8'::uuid]);
    raise exception 'kit: outra org publicou';
  exception when raise_exception then
    if sqlerrm not like 'Só admin%' then raise; end if;
  end;
  if org_kit('00000000-0000-0000-0000-00000000d001', '3303906') is not null then
    raise exception 'kit: org_kit vazou para não membro';
  end if;
  -- coordenador publica
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  perform set_kit_shelters('00000000-0000-0000-0000-00000000d001', '3303906',
                           array['00000000-0000-0000-0000-0000000000e8'::uuid]);
  v := kit_shelters('3303906');
  if jsonb_array_length(v) <> 1 or v->0->>'lat' is null or v->0 ? 'org_id' then raise exception 'kit_shelters: %', v; end if;
  v := org_kit('00000000-0000-0000-0000-00000000d001', '3303906');
  if not (v->>'pode_editar')::boolean or not (v->'abrigos'->0->>'no_kit')::boolean then raise exception 'org_kit: %', v; end if;
  -- lista vazia tira do kit
  perform set_kit_shelters('00000000-0000-0000-0000-00000000d001', '3303906', '{}');
  if jsonb_array_length(kit_shelters('3303906')) <> 0 then raise exception 'kit: abrigo não saiu'; end if;
  raise notice 'kit 72 h: ok';
end $$;
set role anon;
do $$ begin
  if (select anomalia from enso_oni where ano = 2023 and mes = 12) <> 1.96 then raise exception 'anon deveria ler o ONI'; end if;
end $$;
reset role;
delete from exposed_assets where id = '00000000-0000-0000-0000-0000000000e8';

-- ---------------------------------------------------------------------------
-- Migration 39: notificações push (cidadão e equipe)
-- ---------------------------------------------------------------------------
do $$
declare
  ep  text := 'https://fcm.googleapis.com/fcm/send/teste-aparelho-1';
  k   text := 'B' || repeat('A', 86);
  a   text := repeat('a', 22);
  n   int;
  v   jsonb;
  r   record;
  id1 uuid;
  lk  text;
begin
  -- cidadão (papel anônimo)
  set local role anon;
  if push_inscrever(ep, k, a, '3303906') <> 1 then raise exception 'push: inscrição'; end if;
  perform push_inscrever(ep, k, a, '3303906');  -- de novo: não duplica
  begin
    perform push_inscrever('https://exemplo.com/coleta', k, a, '3303906');
    raise exception 'push: aceitou endpoint fora dos serviços de push';
  exception when raise_exception then
    if sqlerrm not like '%não reconhece%' then raise; end if;
  end;
  begin
    perform push_inscrever(ep, 'curta', a, '3303906');
    raise exception 'push: aceitou chave inválida';
  exception when raise_exception then
    if sqlerrm not like '%incompleta%' then raise; end if;
  end;
  -- anônimo não lê as inscrições nem chama as funções do worker
  if exists (select 1 from push_cidadao) then raise exception 'push: anon leu push_cidadao'; end if;
  begin
    perform private.push_cidadao_pendentes();
    raise exception 'push: anon chamou a função do worker';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if (select count(*) from push_cidadao where endpoint = ep) <> 1 then raise exception 'push: duplicou'; end if;

  -- 1ª rodada só grava o nível; depois, subida para alerta máximo avisa uma vez
  delete from private.push_estado;
  if exists (select 1 from private.push_cidadao_pendentes()) then raise exception 'push: avisou na 1ª rodada'; end if;
  update private.push_estado set nivel = 'normal', avisado = null where ibge_code = '3303906';
  insert into external_alerts (provedor, codigo_externo, evento, severidade, inicio, fim, ibge_codes)
  values ('inmet', 'push-39', 'Tempestade', 'alerta_maximo', now() - interval '1 hour', now() + interval '1 hour', '{3303906}');
  select * into r from private.push_cidadao_pendentes();
  if r.ibge_code is distinct from '3303906' or r.nivel <> 'alerta_maximo' or r.antes <> 'normal' or r.slug <> 'petropolis-rj' then
    raise exception 'push: pendente inesperado %', r;
  end if;
  -- o mesmo nível não repete, mesmo depois de cair e subir de novo em menos de 6 h
  if exists (select 1 from private.push_cidadao_pendentes()) then raise exception 'push: repetiu'; end if;
  update private.push_estado set nivel = 'atencao' where ibge_code = '3303906';
  if exists (select 1 from private.push_cidadao_pendentes()) then raise exception 'push: repetiu em 6 h'; end if;
  delete from external_alerts where codigo_externo = 'push-39';

  -- equipe: só membro ativa; cada um vê só os próprios aparelhos
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', true);
  set local role authenticated;
  begin
    perform push_equipe_salvar('00000000-0000-0000-0000-00000000d001', ep, k, a, 'Chrome', '{nivel}', 'alerta');
    raise exception 'push: não membro ativou';
  exception when raise_exception then
    if sqlerrm not like 'Você não faz parte%' then raise; end if;
  end;
  if org_push_inscritos('00000000-0000-0000-0000-00000000d001') is not null then raise exception 'push: inscritos vazou'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  set local role authenticated;
  id1 := push_equipe_salvar('00000000-0000-0000-0000-00000000d001', ep, k, a, 'Chrome no Android',
                            '{nivel,ocorrencia,nivel}', 'alerta');
  begin
    perform push_equipe_salvar('00000000-0000-0000-0000-00000000d001', ep, k, a, 'x', '{sms}', 'alerta');
    raise exception 'push: aceitou tipo desconhecido';
  exception when raise_exception then
    if sqlerrm not like 'Tipo de aviso%' then raise; end if;
  end;
  v := push_equipe_minhas('00000000-0000-0000-0000-00000000d001');
  if jsonb_array_length(v) <> 1 or v->0 ? 'endpoint' or v->0->'tipos' <> '["nivel", "ocorrencia"]'
     or v->0->>'chave' <> encode(sha256(convert_to(ep, 'UTF8')), 'hex') then
    raise exception 'push: minhas %', v;
  end if;
  v := org_push_inscritos('00000000-0000-0000-0000-00000000d001');
  if (v->0->>'inscritos')::int <> 1 then raise exception 'push: inscritos %', v; end if;
  reset role;

  -- eventos do painel: 1ª rodada marca o cursor; depois sai só o que a pessoa escolheu
  delete from private.push_cursor;
  perform private.push_equipe_pendentes();
  insert into org_events (org_id, ibge_code, tipo, nivel, nivel_anterior, titulo) values
    ('00000000-0000-0000-0000-00000000d001', '3303906', 'nivel_subiu', 'alerta', 'atencao', 'Petrópolis subiu para alerta'),
    ('00000000-0000-0000-0000-00000000d001', '3303906', 'nivel_subiu', 'atencao', 'normal', 'Petrópolis subiu para atenção'),
    ('00000000-0000-0000-0000-00000000d001', '3303906', 'nivel_desceu', 'normal', 'alerta', 'Petrópolis voltou ao normal');
  select count(*), max(link) into n, lk from private.push_equipe_pendentes();
  if n <> 1 or lk <> '/painel/sala?m=petropolis-rj' then
    raise exception 'push: equipe recebeu % eventos (esperado 1), link %', n, lk;
  end if;
  if exists (select 1 from private.push_equipe_pendentes()) then raise exception 'push: equipe repetiu'; end if;

  -- cancelar
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  set local role authenticated;
  if push_equipe_remover('00000000-0000-0000-0000-00000000d001', id1) <> 1 then raise exception 'push: remover'; end if;
  reset role;
  set local role anon;
  if push_cancelar(ep) <> 1 then raise exception 'push: cancelar'; end if;
  reset role;
  if exists (select 1 from push_cidadao where endpoint = ep) or exists (select 1 from push_equipe where endpoint = ep) then
    raise exception 'push: cancelamento não apagou';
  end if;
  v := private.aplicar_retencao();
  if not v ? 'push' then raise exception 'push: retenção %', v; end if;
  raise notice 'push: ok';
end $$;
