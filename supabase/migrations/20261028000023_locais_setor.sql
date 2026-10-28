-- Saracura · locais da equipe com o setor e o nível de agora
--
-- org_places trocava "está em setor de risco" por um sim/não, que parecia alarme. Agora cada local próprio traz
-- o setor em que está (dentro ou a até 100 m; o mais perto) e o nível desse setor para o cliente, e o código do
-- município, para a sala de situação mostrar os abrigos do município aberto.

create or replace function org_places(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'proprios', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', x.id, 'tipo', x.tipo, 'subtipo', x.subtipo, 'nome', x.nome, 'endereco', x.endereco,
                    'capacidade', x.capacidade, 'ibge', x.ibge_code, 'municipio', m.nome, 'uf', m.uf,
                    'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6),
                    'setor', s.setor)
                  order by m.nome, x.tipo, x.nome), '[]')
                 from exposed_assets x join municipalities m using (ibge_code)
                 left join lateral (
                   select jsonb_build_object('id', r.id, 'tipologia', r.tipologia, 'grau', r.grau,
                                             'dentro', st_intersects(r.geom, x.geom),
                                             'nivel', coalesce(l.nivel, 'normal')) as setor
                   from risk_areas r
                   left join org_area_level l on l.org_id = p_org and l.risk_area_id = r.id
                   where r.ibge_code = x.ibge_code and r.ativo
                     and (r.org_id is null or r.org_id = p_org)
                     and st_dwithin(r.geom, x.geom, 0.002)
                     and st_dwithin(r.geom::geography, x.geom::geography, 100)
                   order by coalesce(l.nivel, 'normal') desc, st_distance(r.geom, x.geom)
                   limit 1
                 ) s on true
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
