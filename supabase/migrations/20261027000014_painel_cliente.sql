-- Saracura · área logada, fase 1 (clientes, equipe, visão do cliente) e detalhamento da home pública

-- ---------------------------------------------------------------------------
-- Equipe: todo cliente precisa de pelo menos um admin
-- ---------------------------------------------------------------------------
create or replace function private.memberships_keep_admin() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin')
     and exists (select 1 from organizations where id = old.org_id)
     and not exists (select 1 from memberships
                     where org_id = old.org_id and role = 'admin' and user_id <> old.user_id) then
    raise exception 'O cliente precisa de pelo menos um admin.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists memberships_keep_admin on memberships;
create trigger memberships_keep_admin before update or delete on memberships
  for each row execute function private.memberships_keep_admin();

-- ---------------------------------------------------------------------------
-- Clientes da pessoa logada
-- ---------------------------------------------------------------------------
create or replace function my_orgs()
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'nome', o.nome, 'kind', o.kind, 'slug', o.slug, 'role', m.role,
           'municipios', (select count(*) from org_municipalities om where om.org_id = o.id))
         order by o.nome), '[]')
  from memberships m join organizations o on o.id = m.org_id
  where m.user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- Visão do cliente: seus municípios com nível, setores, pessoas e chuva
-- (na fase 2 o nível passa a vir das regras do cliente, em org_area_level)
-- ---------------------------------------------------------------------------
create or replace function org_overview(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with mun as (
    select om.ibge_code from org_municipalities om where om.org_id = p_org and private.is_member(p_org)
  ), am as (
    select r.ibge_code, r.pessoas, coalesce(mt.nivel, 'normal') as nivel
    from risk_areas r join mun using (ibge_code)
    left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo and (r.org_id is null or r.org_id = p_org)
  ), por_mun as (
    select ibge_code,
           max(nivel) as nivel,
           count(*) as setores,
           count(*) filter (where nivel <> 'normal') as setores_em_nivel,
           coalesce(sum(pessoas), 0) as pessoas,
           coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas_em_nivel
    from am group by ibge_code
  ), chuva as (
    select s.ibge_code, max(s.chuva_24h) as chuva_24h, max(s.chuva_72h) as chuva_72h, count(*) as estacoes
    from station_rain_public s join mun using (ibge_code)
    where not s.suspeita group by s.ibge_code
  ), av as (
    select m.ibge_code, max(a.severidade) as severidade, count(*) as avisos
    from external_alerts a join mun m on m.ibge_code = any (a.ibge_codes)
    where a.inicio <= now() and (a.fim is null or a.fim > now())
    group by m.ibge_code
  )
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'org', (select jsonb_build_object('id', id, 'nome', nome, 'kind', kind, 'slug', slug)
            from organizations where id = p_org),
    'municipios', (select coalesce(jsonb_agg(jsonb_build_object(
                      'ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf, 'slug', m.slug,
                      'populacao', m.populacao_2022,
                      'nivel', greatest(coalesce(p.nivel, 'normal'), coalesce(v.severidade, 'normal')),
                      'setores', coalesce(p.setores, 0),
                      'setores_em_nivel', coalesce(p.setores_em_nivel, 0),
                      'pessoas', coalesce(p.pessoas, 0),
                      'pessoas_em_nivel', coalesce(p.pessoas_em_nivel, 0),
                      'chuva_24h', round(c.chuva_24h::numeric, 1),
                      'chuva_72h', round(c.chuva_72h::numeric, 1),
                      'estacoes', coalesce(c.estacoes, 0),
                      'avisos', coalesce(v.avisos, 0))
                    order by greatest(coalesce(p.nivel, 'normal'), coalesce(v.severidade, 'normal')) desc,
                             coalesce(p.pessoas_em_nivel, 0) desc, m.nome), '[]')
                   from mun join municipalities m using (ibge_code)
                   left join por_mun p using (ibge_code)
                   left join chuva c using (ibge_code)
                   left join av v using (ibge_code)),
    'membros', (select count(*) from memberships where org_id = p_org),
    'gerado_em', now()
  ) end
$$;

-- ---------------------------------------------------------------------------
-- Equipe do cliente, com e-mail e último acesso (auth.users não é exposto à API)
-- ---------------------------------------------------------------------------
create or replace function org_members(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else coalesce(jsonb_agg(jsonb_build_object(
           'user_id', m.user_id, 'email', u.email, 'role', m.role, 'desde', m.created_at,
           'ultimo_acesso', u.last_sign_in_at,
           'pendente', u.last_sign_in_at is null)
         order by m.role, u.email), '[]') end
  from memberships m join auth.users u on u.id = m.user_id
  where m.org_id = p_org
$$;

-- Só o servidor (service role) usa: achar a conta de um e-mail já cadastrado ao convidar
create or replace function user_id_by_email(p_email text)
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1
$$;

revoke execute on function user_id_by_email(text) from public, anon, authenticated;
grant execute on function user_id_by_email(text) to service_role;
revoke execute on function private.memberships_keep_admin() from public, anon, authenticated;
grant execute on function my_orgs(), org_overview(uuid), org_members(uuid) to authenticated;
revoke execute on function my_orgs(), org_overview(uuid), org_members(uuid) from anon;

-- ---------------------------------------------------------------------------
-- Home pública: por estado, por tipo de risco e cobertura das estações
-- ---------------------------------------------------------------------------
create or replace function national_breakdown()
returns jsonb language sql stable set search_path = public, extensions as $$
  with am as (
    select r.ibge_code, r.tipologia, r.pessoas, coalesce(mt.nivel, 'normal') as nivel,
           coalesce(mt.estacoes_usadas, 0) as estacoes_usadas
    from risk_areas r left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo and r.origem = 'sgb'
  ), por_mun as (
    select ibge_code, max(nivel) as nivel, coalesce(sum(pessoas), 0) as pessoas,
           coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas_em_nivel,
           count(*) as setores
    from am group by ibge_code
  ), uf as (
    select m.uf,
           count(*) as municipios_com_setor,
           count(*) filter (where p.nivel <> 'normal') as municipios_em_nivel,
           max(p.nivel) as nivel,
           sum(p.setores) as setores,
           sum(p.pessoas) as pessoas,
           sum(p.pessoas_em_nivel) as pessoas_em_nivel
    from por_mun p join municipalities m using (ibge_code)
    group by m.uf
  ), pop as (
    select uf, sum(populacao_2022) as populacao from municipalities group by uf
  ), est as (
    select (select count(*) from stations where ativa) as cadastradas,
           count(*) filter (where ts > now() - interval '3 hours') as com_dado_3h,
           count(*) filter (where suspeita) as em_verificacao
    from station_rain_public
  )
  select jsonb_build_object(
    'por_uf', (select coalesce(jsonb_agg(jsonb_build_object(
                  'uf', pop.uf,
                  'nivel', coalesce(uf.nivel, 'normal'),
                  'municipios_com_setor', coalesce(uf.municipios_com_setor, 0),
                  'municipios_em_nivel', coalesce(uf.municipios_em_nivel, 0),
                  'setores', coalesce(uf.setores, 0),
                  'pessoas', coalesce(uf.pessoas, 0),
                  'pessoas_em_nivel', coalesce(uf.pessoas_em_nivel, 0),
                  'populacao', pop.populacao)
                order by coalesce(uf.nivel, 'normal') desc, coalesce(uf.pessoas_em_nivel, 0) desc, pop.uf), '[]')
               from pop left join uf using (uf)),
    'por_tipologia', (select coalesce(jsonb_agg(jsonb_build_object(
                         'tipologia', t.tipologia, 'setores', t.setores, 'pessoas', t.pessoas,
                         'setores_em_nivel', t.setores_em_nivel, 'pessoas_em_nivel', t.pessoas_em_nivel)
                       order by t.pessoas desc), '[]')
                      from (select coalesce(tipologia, 'Não informada') as tipologia, count(*) as setores,
                                   coalesce(sum(pessoas), 0) as pessoas,
                                   count(*) filter (where nivel <> 'normal') as setores_em_nivel,
                                   coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas_em_nivel
                            from am group by 1) t),
    'cobertura', (select jsonb_build_object(
                    'estacoes', est.cadastradas,
                    'estacoes_com_dado_3h', est.com_dado_3h,
                    'estacoes_em_verificacao', est.em_verificacao,
                    'setores', (select count(*) from am),
                    'setores_com_estacao', (select count(*) from am where estacoes_usadas > 0),
                    'populacao_brasil', (select sum(populacao) from pop))
                  from est),
    'gerado_em', now()
  )
$$;

-- Página do estado: municípios com setores, do mais grave para o menos grave
create or replace function uf_overview(p_uf text)
returns jsonb language sql stable set search_path = public, extensions as $$
  with mun as (
    select ibge_code, nome, slug, populacao_2022 from municipalities where uf = upper(p_uf)
  ), am as (
    select r.ibge_code, r.pessoas, coalesce(mt.nivel, 'normal') as nivel
    from risk_areas r join mun using (ibge_code)
    left join area_metrics_now mt on mt.risk_area_id = r.id
    where r.ativo and r.origem = 'sgb'
  ), por_mun as (
    select ibge_code, max(nivel) as nivel, count(*) as setores,
           count(*) filter (where nivel <> 'normal') as setores_em_nivel,
           coalesce(sum(pessoas), 0) as pessoas,
           coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas_em_nivel
    from am group by ibge_code
  ), chuva as (
    select s.ibge_code, max(s.chuva_24h) as chuva_24h, max(s.chuva_72h) as chuva_72h
    from station_rain_public s join mun using (ibge_code)
    where not s.suspeita group by s.ibge_code
  ), av as (
    select count(*) as avisos, max(severidade) as severidade
    from external_alerts a
    where a.inicio <= now() and (a.fim is null or a.fim > now())
      and exists (select 1 from mun where mun.ibge_code = any (a.ibge_codes))
  )
  select case when not exists (select 1 from mun) then null else jsonb_build_object(
    'uf', upper(p_uf),
    'totais', jsonb_build_object(
      'municipios', (select count(*) from mun),
      'populacao', (select sum(populacao_2022) from mun),
      'municipios_com_setor', (select count(*) from por_mun),
      'municipios_em_nivel', (select count(*) from por_mun where nivel <> 'normal'),
      'setores', (select coalesce(sum(setores), 0) from por_mun),
      'pessoas', (select coalesce(sum(pessoas), 0) from por_mun),
      'setores_em_nivel', (select coalesce(sum(setores_em_nivel), 0) from por_mun),
      'pessoas_em_nivel', (select coalesce(sum(pessoas_em_nivel), 0) from por_mun),
      'avisos', (select avisos from av),
      'severidade', (select coalesce(severidade, 'normal') from av)),
    'municipios', (select coalesce(jsonb_agg(jsonb_build_object(
                      'ibge', m.ibge_code, 'nome', m.nome, 'slug', m.slug, 'populacao', m.populacao_2022,
                      'nivel', p.nivel, 'setores', p.setores, 'setores_em_nivel', p.setores_em_nivel,
                      'pessoas', p.pessoas, 'pessoas_em_nivel', p.pessoas_em_nivel,
                      'chuva_24h', round(c.chuva_24h::numeric, 1), 'chuva_72h', round(c.chuva_72h::numeric, 1))
                    order by p.nivel desc, p.pessoas_em_nivel desc, p.pessoas desc), '[]')
                   from por_mun p join mun m using (ibge_code) left join chuva c using (ibge_code)),
    'gerado_em', now()
  ) end
$$;

grant execute on function national_breakdown(), uf_overview(text) to anon, authenticated;
