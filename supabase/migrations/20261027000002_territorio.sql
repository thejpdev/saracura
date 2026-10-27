-- Saracura · território: áreas de risco e equipamentos expostos
-- org_id nulo = base pública (SGB, IBGE, INEP...). org_id preenchido = dado próprio do cliente.

create table risk_areas (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid references organizations (id) on delete cascade,
  ibge_code       char(7) not null references municipalities (ibge_code),
  origem          text not null check (origem in ('sgb', 'propria')),
  origem_id       text,                      -- id na fonte (ex.: fid do WFS do SGB)
  source_id       uuid,                      -- data_sources.id (FK criada na migration de fontes)
  tipologia       text,
  cobrade         text[] not null default '{}',
  grau            risk_grade not null,
  pessoas         integer,
  domicilios      integer,
  edificacoes     integer,
  data_referencia date,                      -- data da setorização; exibida como "frescor" da área
  descricao       text,
  geom            geometry(MultiPolygon, 4326) not null,
  ativo           boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (origem, origem_id)
);
create index risk_areas_geom_idx on risk_areas using gist (geom);
create index risk_areas_mun_idx  on risk_areas (ibge_code) where ativo;
create index risk_areas_org_idx  on risk_areas (org_id);
create trigger risk_areas_updated_at before update on risk_areas
  for each row execute function set_updated_at();

create type asset_kind as enum ('escola', 'saude', 'abrigo', 'ponte', 'ativo_empresa', 'outro');

create table exposed_assets (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references organizations (id) on delete cascade,
  ibge_code  char(7) not null references municipalities (ibge_code),
  tipo       asset_kind not null,
  nome       text not null,
  endereco   text,
  capacidade integer,                         -- alunos, leitos, vagas de abrigo...
  origem     text not null,                   -- inep, cnes, osm, propria
  origem_id  text,
  geom       geometry(Point, 4326) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (origem, origem_id)
);
create index exposed_assets_geom_idx on exposed_assets using gist (geom);
create index exposed_assets_mun_idx  on exposed_assets (ibge_code, tipo);
create trigger exposed_assets_updated_at before update on exposed_assets
  for each row execute function set_updated_at();
