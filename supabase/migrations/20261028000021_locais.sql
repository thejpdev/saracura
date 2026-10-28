-- Saracura · locais monitorados: escolas, unidades de saúde, abrigos e outros locais dentro ou perto dos setores
--
-- De onde vêm:
--  · Saúde: CNES (Ministério da Saúde), do Brasil todo, com o tipo da unidade (hospital, UBS, pronto atendimento...).
--  · Escolas: cadastro de endereços do Censo 2022 do IBGE (CNEFE), só nos municípios de clientes.
--  · Abrigos e outros: cadastrados pela equipe do cliente no painel (só a equipe vê).
-- O worker carrega os públicos sozinho no loop (ou na hora com "python -m saracura_worker locais").
-- Um local conta para o setor quando está dentro dele ou a até 100 m da borda.

alter table exposed_assets add column if not exists subtipo text;  -- "Hospital", "UBS", "Creche"...

-- Locais a até 100 m de um conjunto de setores (os públicos e, com p_org, os do cliente)
create or replace function private.places_near(p_areas uuid[], p_org uuid)
returns table (id uuid, tipo asset_kind, subtipo text, nome text, endereco text, capacidade int, origem text,
               proprio boolean, area_id uuid, dentro boolean)
language sql stable set search_path = public, extensions as $$
  select distinct on (x.id) x.id, x.tipo, x.subtipo, x.nome, x.endereco, x.capacidade, x.origem,
         x.org_id is not null, r.id, st_intersects(r.geom, x.geom)
  from risk_areas r
  join exposed_assets x
    on x.ibge_code = r.ibge_code
   and (x.org_id is null or x.org_id = p_org)
   and st_dwithin(r.geom, x.geom, 0.002)                       -- recorte rápido em graus (~200 m)
   and st_dwithin(r.geom::geography, x.geom::geography, 100)  -- 100 m de verdade
  where r.id = any (p_areas)
  order by x.id, st_intersects(r.geom, x.geom) desc
$$;

-- Locais de um setor: página pública do setor (p_org de quem é membro traz também os locais próprios)
create or replace function area_places(p_area uuid, p_org uuid default null)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'tipo', p.tipo, 'subtipo', p.subtipo, 'nome', p.nome, 'endereco', p.endereco,
           'capacidade', p.capacidade, 'origem', p.origem, 'proprio', p.proprio, 'dentro', p.dentro)
         order by array_position(array['abrigo', 'saude', 'escola']::asset_kind[], p.tipo) nulls last, p.nome), '[]')
  from private.places_near(array[p_area],
                           case when p_org is not null and private.is_member(p_org) then p_org end) p
$$;

-- Locais nos setores do município que estão em atenção ou acima para o cliente (sala de situação e e-mail)
create or replace function private.places_at_risk(p_org uuid, p_ibge char(7))
returns jsonb language sql stable set search_path = public, extensions as $$
  with em as (
    select l.risk_area_id, l.nivel
    from org_area_level l join risk_areas r on r.id = l.risk_area_id
    where l.org_id = p_org and r.ibge_code = p_ibge and l.nivel <> 'normal'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'tipo', p.tipo, 'subtipo', p.subtipo, 'nome', p.nome, 'proprio', p.proprio,
           'dentro', p.dentro, 'area_id', p.area_id, 'nivel', em.nivel)
         order by em.nivel desc, array_position(array['abrigo', 'saude', 'escola']::asset_kind[], p.tipo) nulls last,
                  p.nome), '[]')
  from private.places_near(array(select risk_area_id from em), p_org) p
  join em on em.risk_area_id = p.area_id
$$;

create or replace function org_places_at_risk(p_org uuid, p_ibge char(7))
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when private.is_member(p_org) then private.places_at_risk(p_org, p_ibge) end
$$;

-- Tela "Locais" do painel: os locais próprios e quantos públicos há em cada município do cliente
create or replace function org_places(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'proprios', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', x.id, 'tipo', x.tipo, 'subtipo', x.subtipo, 'nome', x.nome, 'endereco', x.endereco,
                    'capacidade', x.capacidade, 'municipio', m.nome, 'uf', m.uf,
                    'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6),
                    'em_setor', exists (select 1 from risk_areas r
                                        where r.ibge_code = x.ibge_code and r.ativo
                                          and (r.org_id is null or r.org_id = p_org)
                                          and st_dwithin(r.geom, x.geom, 0.002)
                                          and st_dwithin(r.geom::geography, x.geom::geography, 100)))
                  order by m.nome, x.tipo, x.nome), '[]')
                 from exposed_assets x join municipalities m using (ibge_code)
                 where x.org_id = p_org),
    'publicos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'municipio', m.nome, 'uf', m.uf,
                    'escolas', (select count(*) from exposed_assets x
                                where x.ibge_code = om.ibge_code and x.org_id is null and x.tipo = 'escola'),
                    'saude', (select count(*) from exposed_assets x
                              where x.ibge_code = om.ibge_code and x.org_id is null and x.tipo = 'saude'),
                    'atualizado_em', (select max(x.updated_at) from exposed_assets x
                                      where x.ibge_code = om.ibge_code and x.org_id is null))
                  order by m.nome), '[]')
                 from org_municipalities om join municipalities m using (ibge_code)
                 where om.org_id = p_org)
  ) end
$$;

-- Cadastra ou edita um local do cliente. O município sai da coordenada e precisa ser um dos do cliente.
create or replace function save_place(p_org uuid, p_id uuid, p_tipo text, p_nome text, p_lat double precision,
                                      p_lon double precision, p_subtipo text default null,
                                      p_endereco text default null, p_capacidade int default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_geom geometry := st_setsrid(st_makepoint(p_lon, p_lat), 4326);
  v_ibge char(7);
  v_id uuid;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem cadastrar locais.' using errcode = 'P0001';
  end if;
  if nullif(trim(p_nome), '') is null then
    raise exception 'Dê um nome ao local.' using errcode = 'P0001';
  end if;
  if p_tipo not in ('abrigo', 'escola', 'saude', 'outro') then
    raise exception 'Escolha o tipo do local.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lon is null or p_lat not between -34 and 6 or p_lon not between -74 and -28 then
    raise exception 'Cole a localização do Google Maps (ex.: -15.2471, -40.2570).' using errcode = 'P0001';
  end if;
  select m.ibge_code into v_ibge
  from municipalities m join org_municipalities om on om.ibge_code = m.ibge_code and om.org_id = p_org
  where st_intersects(m.geom, v_geom) limit 1;
  if v_ibge is null then
    raise exception 'Município fora dos acompanhados pelo seu cliente: confira a localização.' using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into exposed_assets (org_id, ibge_code, tipo, subtipo, nome, endereco, capacidade, origem, geom)
    values (p_org, v_ibge, p_tipo::asset_kind, nullif(trim(p_subtipo), ''), trim(p_nome), nullif(trim(p_endereco), ''),
            p_capacidade, 'propria', v_geom)
    returning id into v_id;
  else
    update exposed_assets
       set ibge_code = v_ibge, tipo = p_tipo::asset_kind, subtipo = nullif(trim(p_subtipo), ''), nome = trim(p_nome),
           endereco = nullif(trim(p_endereco), ''), capacidade = p_capacidade, geom = v_geom
     where id = p_id and org_id = p_org
    returning id into v_id;
    if v_id is null then
      raise exception 'Local não encontrado.' using errcode = 'P0001';
    end if;
  end if;
  return v_id;
end $$;

create or replace function delete_place(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem apagar locais.' using errcode = 'P0001';
  end if;
  delete from exposed_assets where id = p_id and org_id = p_org;
end $$;

revoke execute on function private.places_near(uuid[], uuid), private.places_at_risk(uuid, char)
  from public, anon, authenticated;
revoke execute on function org_places_at_risk(uuid, char), org_places(uuid),
                           save_place(uuid, uuid, text, text, double precision, double precision, text, text, int),
                           delete_place(uuid, uuid)
  from public, anon;
grant execute on function org_places_at_risk(uuid, char), org_places(uuid),
                          save_place(uuid, uuid, text, text, double precision, double precision, text, text, int),
                          delete_place(uuid, uuid)
  to authenticated;
