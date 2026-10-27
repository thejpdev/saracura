-- Saracura · operação: estado atual, regras, ocorrências, plano de contingência, notificações, auditoria

-- ---------------------------------------------------------------------------
-- Estado atual (pré-calculado após cada coleta; é o que as telas leem)
-- ---------------------------------------------------------------------------

-- Última leitura de cada estação/variável (janela de 4 dias; dado mais velho não é "atual")
create table station_latest (
  station_id uuid not null references stations (id) on delete cascade,
  variavel   text not null references variables (code),
  ts         timestamptz not null,
  valor      double precision not null,
  primary key (station_id, variavel)
);

-- Métricas por área de risco: compartilhadas entre clientes (vêm só de dado público + área)
create table area_metrics_now (
  risk_area_id      uuid primary key references risk_areas (id) on delete cascade,
  chuva_1h          double precision,
  chuva_24h         double precision,
  chuva_72h         double precision,
  chuva_96h         double precision,
  estacoes_usadas   integer not null default 0,
  dado_mais_antigo  timestamptz,               -- leitura mais velha usada no cálculo
  alertas_externos  uuid[] not null default '{}',
  severidade_externa alert_level not null default 'normal',
  atualizado_em     timestamptz not null default now()
);

-- Regras de cada cliente. condicao é avaliada pelo worker (saracura_worker.rules).
-- Ex.: {"all": [{"metric": "chuva_72h", "op": ">=", "value": 80}, {"metric": "grau", "op": ">=", "value": "alto"}]}
create table rules (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations (id) on delete cascade,
  nome        text not null,
  condicao    jsonb not null,
  nivel       alert_level not null,
  prioridade  integer not null default 100,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index rules_org_idx on rules (org_id) where ativo;
create trigger rules_updated_at before update on rules for each row execute function set_updated_at();

-- Nível de cada área para cada cliente, com o motivo (regra + valores) para explicar a decisão
create table org_area_level (
  org_id       uuid not null references organizations (id) on delete cascade,
  risk_area_id uuid not null references risk_areas (id) on delete cascade,
  nivel        alert_level not null,
  rule_id      uuid references rules (id) on delete set null,
  motivo       jsonb not null default '{}',
  desde        timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (org_id, risk_area_id)
);

-- ---------------------------------------------------------------------------
-- Ocorrências e plano de contingência
-- ---------------------------------------------------------------------------
create type incident_status as enum ('aberta', 'monitorando', 'encerrada');

create table incidents (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations (id) on delete cascade,
  ibge_code    char(7) not null references municipalities (ibge_code),
  titulo       text not null,
  status       incident_status not null default 'aberta',
  nivel        alert_level not null,
  cobrade      text,
  areas        uuid[] not null default '{}',
  aberta_em    timestamptz not null default now(),
  aberta_por   uuid references auth.users (id),        -- nulo = aberta automaticamente por regra
  encerrada_em timestamptz,
  resumo       text,
  updated_at   timestamptz not null default now()
);
create index incidents_org_idx on incidents (org_id, status, aberta_em desc);
-- No máximo uma ocorrência automática aberta por cliente e município
create unique index incidents_one_open_idx on incidents (org_id, ibge_code)
  where status <> 'encerrada' and aberta_por is null;
create trigger incidents_updated_at before update on incidents for each row execute function set_updated_at();

-- Linha do tempo (base do relatório pós-evento)
create table incident_events (
  id          bigint generated always as identity primary key,
  incident_id uuid not null references incidents (id) on delete cascade,
  tipo        text not null,          -- nivel_alterado, acao_concluida, nota, notificacao, area_adicionada...
  descricao   text not null,
  dados       jsonb not null default '{}',
  autor       uuid references auth.users (id),
  em          timestamptz not null default now()
);
create index incident_events_idx on incident_events (incident_id, em);

-- Plano de contingência digital: um checklist por nível
create table plan_checklists (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid not null references organizations (id) on delete cascade,
  nivel     alert_level not null,
  titulo    text not null,
  itens     jsonb not null default '[]',   -- [{"id": "abrigo-1", "texto": "...", "papel": "coordenador"}]
  ativo     boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (org_id, nivel)
);
create trigger plan_checklists_updated_at before update on plan_checklists
  for each row execute function set_updated_at();

create type action_status as enum ('pendente', 'feito', 'nao_aplica');

create table incident_actions (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents (id) on delete cascade,
  item_id     text not null,
  texto       text not null,
  status      action_status not null default 'pendente',
  responsavel uuid references auth.users (id),
  feito_por   uuid references auth.users (id),
  feito_em    timestamptz,
  nota        text,
  fotos       text[] not null default '{}',     -- caminhos no Storage
  unique (incident_id, item_id)
);

-- ---------------------------------------------------------------------------
-- Contatos e notificações
-- ---------------------------------------------------------------------------
create table contacts (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid not null references organizations (id) on delete cascade,
  nome      text not null,
  papel     text,
  telefone  text,
  email     text,
  canais    text[] not null default '{email}' check (canais <@ array['email', 'whatsapp', 'sms', 'push']),
  niveis    alert_level[] not null default '{alerta,alerta_maximo}',
  ativo     boolean not null default true
);
create index contacts_org_idx on contacts (org_id) where ativo;

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations (id) on delete cascade,
  incident_id uuid references incidents (id) on delete cascade,
  contact_id  uuid references contacts (id) on delete set null,
  canal       text not null,
  destino     text not null,
  template    text not null,
  status      text not null default 'pendente' check (status in ('pendente', 'enviado', 'falhou')),
  erro        text,
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz
);
create index notifications_pending_idx on notifications (criado_em) where status = 'pendente';

-- ---------------------------------------------------------------------------
-- Auditoria: toda escrita em tabelas de cliente
-- ---------------------------------------------------------------------------
create table audit_log (
  id         bigint generated always as identity primary key,
  org_id     uuid,
  user_id    uuid,
  acao       text not null,           -- INSERT, UPDATE, DELETE
  entidade   text not null,
  entidade_id text,
  antes      jsonb,
  depois     jsonb,
  em         timestamptz not null default now()
);
create index audit_log_org_idx on audit_log (org_id, em desc);

create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  insert into audit_log (org_id, user_id, acao, entidade, entidade_id, antes, depois)
  values (
    (rec ->> 'org_id')::uuid,
    auth.uid(),
    tg_op,
    tg_table_name,
    rec ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['risk_areas', 'exposed_assets', 'rules', 'incidents', 'incident_actions',
                           'plan_checklists', 'contacts', 'memberships', 'data_sources']
  loop
    execute format('create trigger %I after insert or update or delete on %I
                    for each row execute function audit_trigger()', t || '_audit', t);
  end loop;
end $$;
