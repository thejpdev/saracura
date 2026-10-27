-- Saracura · base: extensões, tenancy e municípios
-- pg_cron e pgmq são habilitados pelo painel do Supabase quando forem usados; nada aqui depende deles.

-- No Supabase as extensões vivem no schema "extensions" (já presente no search_path dos papéis).
create schema if not exists extensions;
create extension if not exists postgis  with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type org_kind    as enum ('prefeitura', 'consorcio', 'estado', 'empresa');
create type member_role as enum ('admin', 'coordenador', 'tecnico', 'leitura');
create type risk_grade  as enum ('baixo', 'medio', 'alto', 'muito_alto');
create type alert_level as enum ('normal', 'atencao', 'alerta', 'alerta_maximo');

-- ---------------------------------------------------------------------------
-- Utilitários
-- ---------------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Normaliza nomes para comparação (acentos, caixa, espaços)
create or replace function norm_name(p text) returns text
language sql immutable as $$
  select regexp_replace(lower(extensions.unaccent('extensions.unaccent', coalesce(p, ''))), '\s+', ' ', 'g')
$$;

-- ---------------------------------------------------------------------------
-- Municípios (carga inicial do IBGE; compartilhado entre todos os clientes)
-- ---------------------------------------------------------------------------
create table municipalities (
  ibge_code      char(7) primary key,
  nome           text not null,
  uf             char(2) not null,
  slug           text not null unique,          -- ex.: petropolis-rj (página pública)
  populacao_2022 integer,
  geom           geometry(MultiPolygon, 4326)
);
create index municipalities_geom_idx on municipalities using gist (geom);
create index municipalities_nome_idx on municipalities (uf, norm_name(nome));

-- ---------------------------------------------------------------------------
-- Organizações (clientes) e membros
-- ---------------------------------------------------------------------------
create table organizations (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null,
  kind       org_kind not null,
  slug       text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on organizations
  for each row execute function set_updated_at();

create table org_municipalities (
  org_id    uuid    not null references organizations (id) on delete cascade,
  ibge_code char(7) not null references municipalities (ibge_code),
  primary key (org_id, ibge_code)
);

create table memberships (
  org_id     uuid not null references organizations (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       member_role not null default 'leitura',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on memberships (user_id);

-- Helpers de autorização usados pelas policies (security definer evita recursão de RLS)
create or replace function is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from memberships where org_id = p_org and user_id = auth.uid()
  )
$$;

create or replace function has_role(p_org uuid, p_roles member_role[]) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from memberships
    where org_id = p_org and user_id = auth.uid() and role = any (p_roles)
  )
$$;
