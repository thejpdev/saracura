-- Saracura · locais no mapa e cadastro sem coordenada
--
--  · area_places passa a trazer a posição de cada local (pino no mapa do setor).
--  · search_places: busca por nome as escolas e unidades de saúde dos municípios do cliente, para cadastrar um
--    abrigo a partir de um local que já existe (a localização vem junto).

create or replace function area_places(p_area uuid, p_org uuid default null)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'tipo', p.tipo, 'subtipo', p.subtipo, 'nome', p.nome, 'endereco', p.endereco,
           'capacidade', p.capacidade, 'origem', p.origem, 'proprio', p.proprio, 'dentro', p.dentro,
           'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6))
         order by array_position(array['abrigo', 'saude', 'escola']::asset_kind[], p.tipo) nulls last, p.nome), '[]')
  from private.places_near(array[p_area],
                           case when p_org is not null and private.is_member(p_org) then p_org end) p
  join exposed_assets x on x.id = p.id
$$;

create or replace function search_places(p_org uuid, p_q text)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with q as (select array_remove(string_to_array(norm_name(trim(p_q)), ' '), '') as palavras)
  select coalesce(jsonb_agg(h order by h->>'nome'), '[]')
  from (
    select jsonb_build_object('id', x.id, 'tipo', x.tipo, 'subtipo', x.subtipo, 'nome', x.nome,
                              'endereco', x.endereco, 'municipio', m.nome, 'uf', m.uf,
                              'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6)) as h
    from exposed_assets x
    join org_municipalities om on om.ibge_code = x.ibge_code and om.org_id = p_org
    join municipalities m on m.ibge_code = x.ibge_code
    where private.is_member(p_org) and x.org_id is null
      and length(trim(p_q)) >= 2
      and (select bool_and(norm_name(x.nome) like '%' || w || '%') from unnest((select palavras from q)) w)
    order by x.nome
    limit 8
  ) s
$$;

revoke execute on function search_places(uuid, text) from public, anon;
grant execute on function search_places(uuid, text) to authenticated;
