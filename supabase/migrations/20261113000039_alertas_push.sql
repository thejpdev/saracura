-- Saracura · notificações no celular e no computador (Web Push, padrão aberto dos navegadores)
--
-- Duas inscrições, as duas guardam só o endereço de entrega que o navegador gera (endpoint) e as duas chaves
-- públicas dele. Nenhum nome, e-mail ou telefone.
--  · push_cidadao: quem toca em "Receber alertas" na página pública de um município. Recebe quando o município
--    sobe para alerta ou alerta máximo (o mesmo nível que a página mostra). Um aparelho segue até 10 municípios.
--  · push_equipe: pessoa do painel, por aparelho e por cliente, com os tipos de aviso que escolheu e o nível
--    mínimo. Recebe a partir dos eventos do cliente (org_events): nível do município, cota de rio, ocorrência
--    aberta e volta ao normal.
-- Quem envia é o worker, no ciclo de 5 min que já existe (nenhum job novo). O site não lê estas tabelas a cada
-- visita: só grava quando a pessoa ativa ou cancela, e o painel conta os inscritos.
-- O envio é cifrado de ponta a ponta (RFC 8291) e assinado com a chave VAPID do Saracura (RFC 8292).

-- ---------------------------------------------------------------------------
-- Inscrições
-- ---------------------------------------------------------------------------
create table if not exists push_cidadao (
  id         bigint generated always as identity primary key,
  endpoint   text not null,
  p256dh     text not null,
  auth       text not null,
  ibge_code  char(7) not null references municipalities (ibge_code) on delete cascade,
  criado_em  timestamptz not null default now(),
  enviado_em timestamptz,
  falhas     smallint not null default 0,
  unique (endpoint, ibge_code)
);
create index if not exists push_cidadao_ibge_idx on push_cidadao (ibge_code);

create table if not exists push_equipe (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  endpoint   text not null,
  p256dh     text not null,
  auth       text not null,
  aparelho   text check (length(aparelho) <= 60),   -- "Chrome no Android": para a pessoa reconhecer na lista
  tipos      text[] not null default '{nivel,rio,ocorrencia}'
             check (tipos <@ array['nivel', 'rio', 'ocorrencia', 'normal']),
  nivel_min  alert_level not null default 'alerta' check (nivel_min <> 'normal'),
  criado_em  timestamptz not null default now(),
  enviado_em timestamptz,
  falhas     smallint not null default 0,
  unique (org_id, endpoint)
);
create index if not exists push_equipe_user_idx on push_equipe (user_id);

-- Nada é lido nem gravado direto pela API: só pelas funções abaixo (o RLS sem política fecha a porta)
alter table push_cidadao enable row level security;
alter table push_equipe enable row level security;
revoke all on push_cidadao, push_equipe from anon, authenticated;

-- Último nível visto e último aviso enviado de cada município com inscrito (deduplicação do cidadão)
create table if not exists private.push_estado (
  ibge_code     char(7) primary key references municipalities (ibge_code) on delete cascade,
  nivel         alert_level not null,
  avisado       alert_level,
  avisado_em    timestamptz,
  atualizado_em timestamptz not null default now()
);
-- Até qual evento do painel (org_events.id) o worker já avisou
create table if not exists private.push_cursor (
  chave  text primary key,
  ultimo bigint not null
);
revoke all on private.push_estado, private.push_cursor from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Validação comum: só serviços de push conhecidos (Google, Mozilla, Apple, Microsoft) e chaves no formato certo.
-- Evita que a tabela vire depósito de URLs arbitrárias e que o worker faça pedidos para qualquer endereço.
-- ---------------------------------------------------------------------------
create or replace function private.push_validar(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql immutable as $$
begin
  if p_endpoint is null or length(p_endpoint) > 1000
     or p_endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    raise exception 'Este navegador usa um serviço de notificação que o Saracura não reconhece.' using errcode = 'P0001';
  end if;
  -- chave P-256 não comprimida (65 bytes) e segredo de 16 bytes, em base64url
  if p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{86,87}={0,2}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{21,22}={0,2}$' then
    raise exception 'A inscrição do navegador veio incompleta. Tente de novo.' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cidadão (página pública; papel anônimo)
-- ---------------------------------------------------------------------------
create or replace function push_inscrever(p_endpoint text, p_p256dh text, p_auth text, p_ibge char(7))
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  perform private.push_validar(p_endpoint, p_p256dh, p_auth);
  if not exists (select 1 from municipalities where ibge_code = p_ibge) then
    raise exception 'Município não encontrado.' using errcode = 'P0001';
  end if;
  select count(*) into n from push_cidadao where endpoint = p_endpoint and ibge_code <> p_ibge;
  if n >= 10 then
    raise exception 'Este aparelho já recebe alertas de 10 municípios. Cancele um deles para seguir outro.'
      using errcode = 'P0001';
  end if;
  insert into push_cidadao (endpoint, p256dh, auth, ibge_code)
  values (p_endpoint, p_p256dh, p_auth, p_ibge)
  on conflict (endpoint, ibge_code) do update set p256dh = excluded.p256dh, auth = excluded.auth, falhas = 0;
  -- o navegador pode ter trocado as chaves: vale para os outros municípios do mesmo aparelho
  update push_cidadao set p256dh = p_p256dh, auth = p_auth
  where endpoint = p_endpoint and (p256dh <> p_p256dh or auth <> p_auth);
  return n + 1;
end $$;

-- Cancela um município (ou todos, sem p_ibge). Saber o endpoint é a prova de que o aparelho é seu.
create or replace function push_cancelar(p_endpoint text, p_ibge char(7) default null)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  delete from push_cidadao where endpoint = p_endpoint and (p_ibge is null or ibge_code = p_ibge);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Equipe (painel; papel autenticado, membro do cliente)
-- ---------------------------------------------------------------------------
create or replace function push_equipe_salvar(p_org uuid, p_endpoint text, p_p256dh text, p_auth text,
                                              p_aparelho text, p_tipos text[], p_nivel_min text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if auth.uid() is null or not private.is_member(p_org) then
    raise exception 'Você não faz parte desta equipe.' using errcode = 'P0001';
  end if;
  perform private.push_validar(p_endpoint, p_p256dh, p_auth);
  if p_tipos is null or not (p_tipos <@ array['nivel', 'rio', 'ocorrencia', 'normal']) then
    raise exception 'Tipo de aviso desconhecido.' using errcode = 'P0001';
  end if;
  if p_nivel_min not in ('atencao', 'alerta', 'alerta_maximo') then
    raise exception 'Escolha o nível mínimo.' using errcode = 'P0001';
  end if;
  if (select count(*) from push_equipe where user_id = auth.uid() and org_id = p_org and endpoint <> p_endpoint) >= 10 then
    raise exception 'Você já ativou 10 aparelhos. Remova um da lista para ativar este.' using errcode = 'P0001';
  end if;
  -- o aparelho é de quem ativou por último (duas pessoas podem usar o mesmo computador da sala)
  insert into push_equipe (org_id, user_id, endpoint, p256dh, auth, aparelho, tipos, nivel_min)
  values (p_org, auth.uid(), p_endpoint, p_p256dh, p_auth, left(nullif(trim(p_aparelho), ''), 60),
          array(select distinct unnest(p_tipos) order by 1), p_nivel_min::alert_level)
  on conflict (org_id, endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        aparelho = coalesce(excluded.aparelho, push_equipe.aparelho), tipos = excluded.tipos,
        nivel_min = excluded.nivel_min, falhas = 0
  returning id into v_id;
  return v_id;
end $$;

-- Remove um aparelho da pessoa: pelo id (lista do painel) ou pelo endpoint (o próprio aparelho)
create or replace function push_equipe_remover(p_org uuid, p_id uuid default null, p_endpoint text default null)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  delete from push_equipe
  where org_id = p_org and user_id = auth.uid()
    and ((p_id is not null and id = p_id) or (p_endpoint is not null and endpoint = p_endpoint));
  get diagnostics n = row_count;
  return n;
end $$;

-- Aparelhos da pessoa neste cliente. O endpoint não sai: vai o resumo (SHA-256), que a tela compara com o do
-- próprio navegador para saber qual linha é "este aparelho".
create or replace function push_equipe_minhas(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'aparelho', aparelho, 'tipos', to_jsonb(tipos), 'nivel_min', nivel_min,
           'criado_em', criado_em, 'enviado_em', enviado_em,
           'chave', encode(sha256(convert_to(endpoint, 'UTF8')), 'hex'))
         order by criado_em desc), '[]')
  from push_equipe
  where org_id = p_org and user_id = auth.uid() and private.is_member(p_org)
$$;

-- Moradores inscritos nos alertas de cada município do cliente (só a contagem; membros do cliente)
create or replace function org_push_inscritos(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else
    coalesce((select jsonb_agg(jsonb_build_object('ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf, 'slug', m.slug,
                                                  'inscritos', (select count(*) from push_cidadao p
                                                                where p.ibge_code = m.ibge_code))
                               order by m.nome)
              from org_municipalities om join municipalities m using (ibge_code)
              where om.org_id = p_org), '[]') end
$$;

revoke execute on function private.push_validar(text, text, text) from public, anon, authenticated;
revoke execute on function push_inscrever(text, text, text, char), push_cancelar(text, char),
  push_equipe_salvar(uuid, text, text, text, text, text[], text), push_equipe_remover(uuid, uuid, text),
  push_equipe_minhas(uuid), org_push_inscritos(uuid) from public;
grant execute on function push_inscrever(text, text, text, char), push_cancelar(text, char) to anon, authenticated;
-- o Supabase concede execução ao papel anônimo em toda função nova do schema public: as da equipe ficam só com quem
-- tem login (elas também conferem auth.uid() e a participação no cliente)
revoke execute on function push_equipe_salvar(uuid, text, text, text, text, text[], text),
  push_equipe_remover(uuid, uuid, text), push_equipe_minhas(uuid), org_push_inscritos(uuid) from anon;
grant execute on function push_equipe_salvar(uuid, text, text, text, text, text[], text),
  push_equipe_remover(uuid, uuid, text), push_equipe_minhas(uuid), org_push_inscritos(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Worker: o que enviar nesta rodada
-- ---------------------------------------------------------------------------

-- Municípios com inscrito que subiram para alerta ou alerta máximo desde a última rodada. O nível é o da página
-- pública (setores do SGB, aviso oficial em vigor e chuva das estações). Regras para não virar ruído:
--  · só subida, e só para alerta ou acima;
--  · o mesmo nível (ou menor) não repete em 6 h; subir de alerta para alerta máximo avisa de novo;
--  · município que entra agora na lista só grava o nível (quem se inscreveu já viu a página).
create or replace function private.push_cidadao_pendentes()
returns table (ibge_code char(7), nome text, uf char(2), slug text, nivel alert_level, antes alert_level)
language plpgsql set search_path = public, extensions as $$
#variable_conflict use_column
begin
  delete from private.push_estado s where not exists (select 1 from push_cidadao p where p.ibge_code = s.ibge_code);

  drop table if exists _push_agora;
  create temp table _push_agora on commit drop as
    select m.ibge_code, m.nome, m.uf, m.slug, greatest(
             (select coalesce(max(mt.nivel), 'normal') from risk_areas r
              join area_metrics_now mt on mt.risk_area_id = r.id
              where r.ibge_code = m.ibge_code and r.ativo and r.org_id is null),
             (select coalesce(max(e.severidade), 'normal') from external_alerts e
              where e.inicio <= now() and (e.fim is null or e.fim > now())
                and (m.ibge_code = any (e.ibge_codes) or st_intersects(e.geom, m.geom))),
             (select coalesce(max(rain_level(c.chuva_1h, c.chuva_24h, c.chuva_72h)), 'normal')
              from station_rain_public c where c.ibge_code = m.ibge_code)) as nivel,
           s.nivel as antes, s.avisado, s.avisado_em
    from municipalities m
    left join private.push_estado s on s.ibge_code = m.ibge_code
    where m.ibge_code in (select distinct p.ibge_code from push_cidadao p);

  drop table if exists _push_envio;
  create temp table _push_envio on commit drop as
    select g.ibge_code, g.nome, g.uf, g.slug, g.nivel, g.antes from _push_agora g
    where g.antes is not null and g.nivel >= 'alerta' and g.nivel > g.antes
      and not (g.avisado is not null and g.avisado >= g.nivel and g.avisado_em > now() - interval '6 hours');

  insert into private.push_estado as s (ibge_code, nivel, atualizado_em)
  select g.ibge_code, g.nivel, now() from _push_agora g
  on conflict (ibge_code) do update set nivel = excluded.nivel, atualizado_em = now()
    where s.nivel is distinct from excluded.nivel;
  update private.push_estado s set avisado = v.nivel, avisado_em = now()
  from _push_envio v where s.ibge_code = v.ibge_code;

  return query select v.ibge_code, v.nome::text, v.uf, v.slug, v.nivel, v.antes from _push_envio v;
end $$;

-- Eventos novos do painel com o aparelho de cada pessoa que quer recebê-los. Na primeira execução só marca onde
-- parou (sem isso o primeiro envio repetiria os últimos 90 dias). Evento com mais de 2 h não sai (worker parado).
create or replace function private.push_equipe_pendentes()
returns table (event_id bigint, inscricao uuid, endpoint text, p256dh text, auth text, org_nome text,
               tipo text, nivel alert_level, titulo text, resumo text, link text)
language plpgsql set search_path = public, extensions as $$
#variable_conflict use_column
declare
  v_ultimo bigint;
  v_max bigint;
begin
  select coalesce(max(id), 0) into v_max from org_events;
  select c.ultimo into v_ultimo from private.push_cursor c where c.chave = 'equipe' for update;
  if v_ultimo is null then
    insert into private.push_cursor (chave, ultimo) values ('equipe', v_max) on conflict (chave) do nothing;
    return;
  end if;
  if v_max <= v_ultimo then
    return;
  end if;
  update private.push_cursor set ultimo = v_max where chave = 'equipe';
  return query
    select e.id, s.id, s.endpoint, s.p256dh, s.auth, o.nome, e.tipo, e.nivel, e.titulo, e.resumo,
           case when e.incident_id is not null then '/painel/ocorrencias/' || e.incident_id
                when m.slug is not null then '/painel/sala?m=' || m.slug
                else '/painel' end
    from org_events e
    join push_equipe s on s.org_id = e.org_id
    join memberships mb on mb.org_id = s.org_id and mb.user_id = s.user_id
    join organizations o on o.id = e.org_id
    left join municipalities m on m.ibge_code = e.ibge_code
    where e.id > v_ultimo and e.id <= v_max and e.criado_em > now() - interval '2 hours'
      and ((e.tipo = 'nivel_subiu' and 'nivel' = any (s.tipos) and e.nivel >= s.nivel_min)
        or (e.tipo = 'rio_subiu' and 'rio' = any (s.tipos) and e.nivel >= s.nivel_min)
        or (e.tipo = 'ocorrencia_aberta' and 'ocorrencia' = any (s.tipos))
        or (e.tipo in ('nivel_desceu', 'rio_desceu') and e.nivel = 'normal' and 'normal' = any (s.tipos)
            and e.nivel_anterior >= s.nivel_min))
    order by s.id, e.id;
end $$;

revoke execute on function private.push_cidadao_pendentes(), private.push_equipe_pendentes()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Retenção: igual à migration 37, mais a limpeza das inscrições
--  · aparelho que falhou 3 vezes seguidas (o endereço que o serviço diz que não existe mais sai na hora, no worker);
--  · aparelho da equipe de quem saiu do cliente.
-- As inscrições só crescem quando alguém toca no botão; o estado de dedup tem no máximo uma linha por município.
-- ---------------------------------------------------------------------------
create or replace function private.aplicar_retencao() returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  a int; b int; c int; d int; e int; f int; g int; h int;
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
  delete from push_cidadao where falhas >= 3;
  get diagnostics g = row_count;
  delete from push_equipe p
  where p.falhas >= 3
     or not exists (select 1 from memberships mb where mb.org_id = p.org_id and mb.user_id = p.user_id);
  get diagnostics h = row_count;
  -- partição de mês que já terminou há mais de 8 dias está vazia (ou quase): sai inteira
  perform ensure_observation_partitions();
  select coalesce(array_agg(p), '{}') into partes from drop_old_observation_partitions(interval '9 days') p;
  return jsonb_build_object('brutas_janelas', a, 'brutas', b, 'hora_chuva', c, 'hora', d, 'dia', e,
                            'coletas', f, 'push', g + h, 'particoes_removidas', partes);
end $$;

revoke execute on function private.aplicar_retencao() from public, anon, authenticated;
