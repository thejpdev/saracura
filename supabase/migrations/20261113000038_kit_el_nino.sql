-- Saracura · Kit 72 horas (abrigos publicados pela equipe) e El Niño (índice ONI da NOAA)
--
-- 1. Kit 72 h: a página pública /<município>/kit mostra os abrigos que a equipe do cliente escolheu publicar.
--    Até aqui todo abrigo cadastrado no painel era só da equipe; agora cada um tem a marca "no_kit". Quem marca
--    é admin ou coordenador, pela tela "Material de campanha". A página pública lê por kit_shelters, que devolve
--    só nome, endereço, capacidade e posição dos marcados (nada da equipe, nada dos outros locais).
-- 2. El Niño: o worker baixa o ONI (Oceanic Niño Index, NOAA/CPC, domínio público), uma linha por trimestre
--    móvel desde 1950, e grava aqui. São ~12 linhas novas por ano, com upsert pela chave (ano, mês): a tabela não
--    cresce além de ~1.000 linhas e por isso não entra em private.aplicar_retencao().

-- ---------------------------------------------------------------------------
-- ONI: anomalia da temperatura do mar na região Niño 3.4, média de 3 meses
-- ---------------------------------------------------------------------------
create table if not exists enso_oni (
  ano           int  not null,
  mes           int  not null check (mes between 1 and 12),  -- mês central do trimestre (DJF = 1, NDJ = 12)
  trimestre     text not null,                               -- DJF, JFM, ... NDJ
  total         numeric(5, 2),                               -- °C
  anomalia      numeric(4, 2) not null,                      -- °C em relação à média de 30 anos
  atualizado_em timestamptz not null default now(),
  primary key (ano, mes)
);

alter table enso_oni enable row level security;
drop policy if exists read_all on enso_oni;
create policy read_all on enso_oni for select using (true);
grant select on enso_oni to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Abrigos publicados no Kit 72 h
-- ---------------------------------------------------------------------------
alter table exposed_assets add column if not exists no_kit boolean not null default false;

-- Abrigos que a Defesa Civil publicou para o município (página pública do kit e cartaz)
create or replace function kit_shelters(p_ibge char(7))
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'nome', x.nome, 'endereco', x.endereco, 'capacidade', x.capacidade,
           'lat', round(st_y(x.geom)::numeric, 5), 'lon', round(st_x(x.geom)::numeric, 5))
         order by x.nome), '[]')
  from exposed_assets x
  where x.ibge_code = p_ibge and x.tipo = 'abrigo' and x.no_kit and x.org_id is not null
$$;

-- Abrigos do cliente num município, com a marca do kit (tela "Material de campanha"; só membros)
create or replace function org_kit(p_org uuid, p_ibge char(7))
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'abrigos', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', x.id, 'nome', x.nome, 'endereco', x.endereco, 'capacidade', x.capacidade,
                  'no_kit', x.no_kit) order by x.nome), '[]')
                from exposed_assets x
                where x.org_id = p_org and x.ibge_code = p_ibge and x.tipo = 'abrigo')
  ) end
$$;

-- Escolhe quais abrigos do cliente aparecem no kit do município: os de p_ids sim, os outros não
create or replace function set_kit_shelters(p_org uuid, p_ibge char(7), p_ids uuid[])
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenador publica abrigos no kit.' using errcode = 'P0001';
  end if;
  update exposed_assets
     set no_kit = (id = any (coalesce(p_ids, '{}'))), updated_at = now()
   where org_id = p_org and ibge_code = p_ibge and tipo = 'abrigo'
     and no_kit is distinct from (id = any (coalesce(p_ids, '{}')));
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on function kit_shelters(char) to anon, authenticated;
revoke execute on function org_kit(uuid, char) from public, anon;
grant execute on function org_kit(uuid, char) to authenticated;
revoke execute on function set_kit_shelters(uuid, char, uuid[]) from public, anon;
grant execute on function set_kit_shelters(uuid, char, uuid[]) to authenticated;
