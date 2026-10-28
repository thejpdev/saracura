-- Saracura · monitoramento para empresas: ativos (fábrica, loja, subestação, trecho de rodovia) perto de setores
--
-- Um ativo é um local próprio do cliente com tipo 'ativo_empresa'. Ele conta para um setor de risco quando está
-- dentro ou a até 500 m da borda (os outros locais continuam com 100 m): uma operação a 300 m de uma encosta já
-- sente o deslizamento (acesso, energia, funcionários). Com isso o ativo aparece, sem nada novo, na sala de
-- situação, nas páginas de setor e no e-mail de aviso quando o setor sobe de nível.
--
-- Empresas têm ativos em muitos municípios: ao cadastrar um ativo num município que o cliente ainda não
-- acompanha, o município entra na lista do cliente (só para clientes do tipo empresa). Prefeituras seguem
-- limitadas aos próprios municípios.
--
-- Importação: import_places recebe as linhas de uma planilha (nome, lat, lon, tipo, endereço) e cadastra uma a
-- uma, devolvendo quantas entraram e o erro de cada linha que ficou de fora.

-- Distância (m) em que um local conta para um setor
create or replace function private.place_radius(p_tipo asset_kind)
returns int language sql immutable as $$
  select case when p_tipo = 'ativo_empresa' then 500 else 100 end
$$;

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
   and st_dwithin(r.geom, x.geom, 0.006)                                                -- recorte rápido (~600 m)
   and st_dwithin(r.geom::geography, x.geom::geography, private.place_radius(x.tipo))  -- 100 m ou 500 m de verdade
  where r.id = any (p_areas)
  order by x.id, st_intersects(r.geom, x.geom) desc
$$;

-- Locais da equipe com o setor mais preocupante por perto (agora com a distância e o raio de cada tipo)
create or replace function org_places(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'empresa', (select kind = 'empresa' from organizations where id = p_org),
    'proprios', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', x.id, 'tipo', x.tipo, 'subtipo', x.subtipo, 'nome', x.nome, 'endereco', x.endereco,
                    'capacidade', x.capacidade, 'ibge', x.ibge_code, 'municipio', m.nome, 'uf', m.uf,
                    'lat', round(st_y(x.geom)::numeric, 6), 'lon', round(st_x(x.geom)::numeric, 6),
                    'raio_m', private.place_radius(x.tipo),
                    'setor', s.setor)
                  order by m.nome, x.tipo, x.nome), '[]')
                 from exposed_assets x join municipalities m using (ibge_code)
                 left join lateral (
                   select jsonb_build_object('id', r.id, 'tipologia', r.tipologia, 'grau', r.grau,
                                             'dentro', st_intersects(r.geom, x.geom),
                                             'distancia_m', round(st_distance(r.geom::geography, x.geom::geography)),
                                             'nivel', coalesce(l.nivel, 'normal'),
                                             'chuva_24h', round(mt.chuva_24h::numeric, 1)) as setor
                   from risk_areas r
                   left join org_area_level l on l.org_id = p_org and l.risk_area_id = r.id
                   left join area_metrics_now mt on mt.risk_area_id = r.id
                   where r.ibge_code = x.ibge_code and r.ativo
                     and (r.org_id is null or r.org_id = p_org)
                     and st_dwithin(r.geom, x.geom, 0.006)
                     and st_dwithin(r.geom::geography, x.geom::geography, private.place_radius(x.tipo))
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

-- Cadastro e edição: aceita ativo de empresa; empresa pode cadastrar em município novo (que entra na lista)
create or replace function save_place(p_org uuid, p_id uuid, p_tipo text, p_nome text, p_lat double precision,
                                      p_lon double precision, p_subtipo text default null,
                                      p_endereco text default null, p_capacidade int default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_geom geometry := st_setsrid(st_makepoint(p_lon, p_lat), 4326);
  v_empresa boolean;
  v_ibge char(7);
  v_id uuid;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem cadastrar locais.' using errcode = 'P0001';
  end if;
  if nullif(trim(p_nome), '') is null then
    raise exception 'Dê um nome ao local.' using errcode = 'P0001';
  end if;
  if p_tipo not in ('abrigo', 'escola', 'saude', 'ativo_empresa', 'outro') then
    raise exception 'Escolha o tipo do local.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lon is null or p_lat not between -34 and 6 or p_lon not between -74 and -28 then
    raise exception 'Cole a localização do Google Maps (ex.: -15.2471, -40.2570).' using errcode = 'P0001';
  end if;
  select kind = 'empresa' into v_empresa from organizations where id = p_org;
  select m.ibge_code into v_ibge
  from municipalities m
  where st_intersects(m.geom, v_geom)
    and (v_empresa or exists (select 1 from org_municipalities om where om.org_id = p_org and om.ibge_code = m.ibge_code))
  limit 1;
  if v_ibge is null then
    raise exception '%', case when v_empresa then 'A localização não cai em nenhum município do Brasil: confira a latitude e a longitude.'
                              else 'Município fora dos acompanhados pelo seu cliente: confira a localização.' end
      using errcode = 'P0001';
  end if;
  if v_empresa then
    insert into org_municipalities (org_id, ibge_code) values (p_org, v_ibge) on conflict do nothing;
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

-- Importação de planilha: [{linha, nome, lat, lon, tipo, subtipo, endereco}], até 2.000 linhas por vez.
-- Linha com o mesmo nome e no mesmo ponto (até 10 m) de um local já cadastrado é pulada, para dar para importar
-- a mesma planilha de novo sem duplicar.
create or replace function import_places(p_org uuid, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  it jsonb;
  n_ok int := 0;
  n_rep int := 0;
  erros jsonb := '[]';
  v_lat double precision;
  v_lon double precision;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem importar locais.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A planilha está vazia.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_itens) > 2000 then
    raise exception 'Importe até 2.000 linhas por vez.' using errcode = 'P0001';
  end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    begin
      if nullif(trim(it ->> 'lat'), '') is null or nullif(trim(it ->> 'lon'), '') is null then
        erros := erros || jsonb_build_object('linha', it -> 'linha', 'erro', 'Falta a latitude ou a longitude.');
        continue;
      end if;
      v_lat := (it ->> 'lat')::double precision;
      v_lon := (it ->> 'lon')::double precision;
      if exists (select 1 from exposed_assets x
                 where x.org_id = p_org and lower(x.nome) = lower(trim(it ->> 'nome'))
                   and st_dwithin(x.geom::geography, st_setsrid(st_makepoint(v_lon, v_lat), 4326)::geography, 10)) then
        n_rep := n_rep + 1;
        continue;
      end if;
      perform save_place(p_org, null, coalesce(nullif(it ->> 'tipo', ''), 'ativo_empresa'), it ->> 'nome', v_lat, v_lon,
                         it ->> 'subtipo', it ->> 'endereco', null);
      n_ok := n_ok + 1;
    exception
      when invalid_text_representation then
        erros := erros || jsonb_build_object('linha', it -> 'linha', 'erro', 'Latitude ou longitude não é um número.');
      when sqlstate 'P0001' then
        erros := erros || jsonb_build_object('linha', it -> 'linha', 'erro', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('criados', n_ok, 'repetidos', n_rep, 'erros', erros);
end $$;

revoke execute on function private.place_radius(asset_kind) from public, anon, authenticated;
revoke execute on function import_places(uuid, jsonb) from public, anon;
grant execute on function import_places(uuid, jsonb) to authenticated;
