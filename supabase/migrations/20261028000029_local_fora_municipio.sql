-- Saracura · local fora dos municípios acompanhados: o erro diz em qual município o ponto cai
--
-- Antes: "Município fora dos acompanhados pelo seu cliente". Agora: "Esse ponto fica em Teresópolis (RJ), que não está
-- entre os municípios acompanhados...". Ajuda com abrigos perto da divisa e com coordenada trocada. A regra não muda:
-- prefeitura só cadastra nos municípios do contrato; empresa cadastra em qualquer um (e o município entra na lista).
-- Vale também para a importação de planilha, que usa esta função linha a linha.

create or replace function save_place(p_org uuid, p_id uuid, p_tipo text, p_nome text, p_lat double precision,
                                      p_lon double precision, p_subtipo text default null,
                                      p_endereco text default null, p_capacidade int default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_geom geometry := st_setsrid(st_makepoint(p_lon, p_lat), 4326);
  v_empresa boolean;
  v_ibge char(7);
  v_fora text;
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
    select m.nome || ' (' || m.uf || ')' into v_fora
    from municipalities m where st_intersects(m.geom, v_geom) limit 1;
    if v_fora is null then
      raise exception 'A localização não cai em nenhum município do Brasil: confira a latitude e a longitude.'
        using errcode = 'P0001';
    end if;
    raise exception 'Esse ponto fica em %, que não está entre os municípios acompanhados: confira a localização ou peça para incluir o município.', v_fora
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
