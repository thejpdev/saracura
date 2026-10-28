-- Saracura · fotos nas ocorrências e qualidade da chuva do CEMADEN

-- ---------------------------------------------------------------------------
-- Chuva zero do CEMADEN
-- O CEMADEN manda "-" (nunca 0) nas janelas sem chuva, e o worker não grava "-". Antes, a janela ausente
-- ficava vazia ("sem dado") e a última janela com chuva podia ficar valendo por até 3 h depois de parar.
-- Agora vale só a leitura mais recente de cada estação; janela ausente nela é 0 mm. A estação que mandou
-- leitura sem nenhuma janela (sem chuva há 4 dias) fica com tudo em 0, pela hora em stations.ultima_leitura.
-- ---------------------------------------------------------------------------
alter table stations add column if not exists ultima_leitura timestamptz;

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
       case when s.seca and not s.tem_raw then s.ultima_leitura else coalesce(s.acc_ts, s.raw_ts) end as ts
from s
where s.tem_acc or s.tem_raw or s.seca;

-- o worker passa a mandar a hora da leitura mesmo sem valor (mesma mudança está no catálogo do worker)
update data_sources set mapping = mapping || '{"vazio_e_zero": true}'
where slug = 'cemaden-mapa-pluviometros' and not (mapping ? 'vazio_e_zero');

-- ---------------------------------------------------------------------------
-- Fotos nas ocorrências
-- Arquivo no bucket privado "ocorrencias", em <org>/<ocorrência>/<arquivo>. Só a equipe da organização vê.
-- Envia quem pode marcar ações (admin, coordenação, técnico). Apaga: admin e coordenação, qualquer uma;
-- técnico, só as próprias.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ocorrencias', 'ocorrencias', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create table if not exists incident_photos (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents (id) on delete cascade,
  action_id   uuid references incident_actions (id) on delete set null,
  path        text not null unique,
  legenda     text,
  autor       uuid references auth.users (id) default auth.uid(),
  criada_em   timestamptz not null default now()
);
create index if not exists incident_photos_idx on incident_photos (incident_id, criada_em);
alter table incident_photos enable row level security;
drop policy if exists member_read on incident_photos;
create policy member_read on incident_photos for select to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id and private.is_member(i.org_id)));

-- Organização dona do arquivo: a primeira pasta do caminho (nulo se não for um id)
create or replace function private.photo_org(p_name text)
returns uuid language sql immutable set search_path = public as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function private.photo_org(text) to authenticated;

drop policy if exists ocorrencias_ver on storage.objects;
drop policy if exists ocorrencias_enviar on storage.objects;
drop policy if exists ocorrencias_apagar on storage.objects;
create policy ocorrencias_ver on storage.objects for select to authenticated
  using (bucket_id = 'ocorrencias' and private.is_member(private.photo_org(name)));
create policy ocorrencias_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'ocorrencias'
              and private.has_role(private.photo_org(name), '{admin,coordenador,tecnico}'));
create policy ocorrencias_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'ocorrencias'
         and (private.has_role(private.photo_org(name), '{admin,coordenador}')
              or (owner_id = auth.uid()::text and private.has_role(private.photo_org(name), '{tecnico}'))));

-- Registra a foto já enviada ao Storage e põe na linha do tempo
create or replace function add_incident_photo(p_incident uuid, p_path text, p_legenda text default null,
                                              p_action uuid default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare inc incidents; v_acao text; v_id uuid; v_leg text := nullif(left(trim(coalesce(p_legenda, '')), 300), '');
begin
  select * into inc from incidents where id = p_incident;
  if inc.id is null or not private.has_role(inc.org_id, '{admin,coordenador,tecnico}') then
    raise exception 'Sem permissão para enviar fotos nesta ocorrência.' using errcode = 'P0001';
  end if;
  if p_path is null or p_path not like inc.org_id || '/' || inc.id || '/%' or p_path like '%..%' then
    raise exception 'Caminho da foto inválido.' using errcode = 'P0001';
  end if;
  if p_action is not null then
    select texto into v_acao from incident_actions where id = p_action and incident_id = inc.id;
    if v_acao is null then
      raise exception 'Ação não encontrada nesta ocorrência.' using errcode = 'P0001';
    end if;
  end if;
  insert into incident_photos (incident_id, action_id, path, legenda, autor)
  values (inc.id, p_action, p_path, v_leg, auth.uid())
  returning id into v_id;
  insert into incident_events (incident_id, tipo, descricao, autor, dados)
  values (inc.id, 'foto', coalesce(v_leg, 'Foto adicionada') || coalesce(' · ação: ' || v_acao, ''), auth.uid(),
          jsonb_build_object('foto', v_id));
  return v_id;
end $$;

-- Apaga o registro e devolve o caminho, para o site apagar o arquivo do Storage
create or replace function delete_incident_photo(p_id uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare f incident_photos; v_org uuid;
begin
  select * into f from incident_photos where id = p_id;
  select org_id into v_org from incidents where id = f.incident_id;
  if f.id is null or not (private.has_role(v_org, '{admin,coordenador}')
                          or (f.autor = auth.uid() and private.has_role(v_org, '{tecnico}'))) then
    raise exception 'Sem permissão para apagar esta foto.' using errcode = 'P0001';
  end if;
  delete from incident_photos where id = p_id;
  insert into incident_events (incident_id, tipo, descricao, autor, dados)
  values (f.incident_id, 'foto_removida', 'Foto removida' || coalesce(': ' || f.legenda, ''), auth.uid(),
          jsonb_build_object('foto', p_id));
  return f.path;
end $$;

-- Detalhe da ocorrência, agora com as fotos (e o id da foto nos eventos de foto)
create or replace function incident_detail(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when i.id is null or not private.is_member(i.org_id) then null else jsonb_build_object(
    'id', i.id, 'org_id', i.org_id, 'titulo', i.titulo, 'status', i.status, 'nivel', i.nivel, 'resumo', i.resumo,
    'aberta_em', i.aberta_em, 'encerrada_em', i.encerrada_em, 'automatica', i.aberta_por is null,
    'aberta_por', (select email from auth.users where id = i.aberta_por),
    'municipio', (select jsonb_build_object('nome', nome, 'uf', uf, 'slug', slug) from municipalities where ibge_code = i.ibge_code),
    'pode_editar', private.has_role(i.org_id, '{admin,coordenador}'),
    'pode_marcar', private.has_role(i.org_id, '{admin,coordenador,tecnico}'),
    'pode_anotar', true,
    'setores', (select jsonb_build_object('total', count(*), 'pessoas', coalesce(sum(r.pessoas), 0))
                from risk_areas r where r.id = any (i.areas)),
    'acoes', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', a.id, 'texto', a.texto, 'status', a.status, 'nivel', split_part(a.item_id, ':', 1),
                 'feito_em', a.feito_em, 'feito_por', u.email, 'nota', a.nota)
               order by split_part(a.item_id, ':', 1)::alert_level, a.texto), '[]')
              from incident_actions a left join auth.users u on u.id = a.feito_por where a.incident_id = i.id),
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', e.id, 'tipo', e.tipo, 'descricao', e.descricao, 'em', e.em, 'autor', u.email,
                   'foto', e.dados->>'foto')
                 order by e.em desc, e.id desc), '[]')
                from incident_events e left join auth.users u on u.id = e.autor where e.incident_id = i.id),
    'fotos', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', f.id, 'path', f.path, 'legenda', f.legenda, 'acao', f.action_id, 'em', f.criada_em,
                 'autor', u.email,
                 'pode_apagar', private.has_role(i.org_id, '{admin,coordenador}')
                                or (f.autor = auth.uid() and private.has_role(i.org_id, '{tecnico}')))
               order by f.criada_em), '[]')
              from incident_photos f left join auth.users u on u.id = f.autor where f.incident_id = i.id)
  ) end
  from (select 1) one left join incidents i on i.id = p_id
$$;

revoke execute on function add_incident_photo(uuid, text, text, uuid), delete_incident_photo(uuid) from public, anon;
grant execute on function add_incident_photo(uuid, text, text, uuid), delete_incident_photo(uuid) to authenticated;
