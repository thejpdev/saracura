-- Saracura · área logada, fases 2 e 3: alertas por setor, contatos e e-mail, ocorrências e plano de contingência
--
-- Como funciona:
--  · Cada cliente tem limiares de chuva (1 h, 24 h, 72 h) para atenção, alerta e alerta máximo, em dois perfis:
--    setores de grau "muito alto" e os demais. Sem ajuste, valem os limiares de referência (rain_level).
--  · A cada coleta o worker chama evaluate_org_levels(): calcula o nível de cada setor para cada cliente
--    (maior entre a chuva pelos limiares dele e o aviso oficial, se ele usa o aviso) e grava em org_area_level.
--  · Quando o nível de um município do cliente muda: grava um evento (org_events), põe e-mails na fila
--    (notifications) e abre ou atualiza a ocorrência automática com o checklist do plano de contingência.
--  · As telas usam só as funções deste arquivo (security definer, com checagem de papel).

-- ---------------------------------------------------------------------------
-- Configuração e limiares do cliente
-- ---------------------------------------------------------------------------
alter table organizations
  add column if not exists usar_aviso_oficial boolean not null default true,
  -- nível a partir do qual a ocorrência abre sozinha; nulo = nunca
  add column if not exists ocorrencia_auto alert_level default 'alerta';

create table if not exists org_thresholds (
  org_id    uuid not null references organizations (id) on delete cascade,
  perfil    text not null check (perfil in ('padrao', 'muito_alto')),
  nivel     alert_level not null check (nivel <> 'normal'),
  chuva_1h  numeric check (chuva_1h > 0),
  chuva_24h numeric check (chuva_24h > 0),
  chuva_72h numeric check (chuva_72h > 0),
  updated_at timestamptz not null default now(),
  primary key (org_id, perfil, nivel)
);
alter table org_thresholds enable row level security;
create policy member_read on org_thresholds for select to authenticated using (private.is_member(org_id));

-- Limiares de referência (os mesmos de rain_level)
create or replace function reference_thresholds()
returns table (nivel alert_level, chuva_1h numeric, chuva_24h numeric, chuva_72h numeric)
language sql immutable set search_path = public, extensions as $$
  values ('atencao'::alert_level, 20::numeric, 40::numeric, 80::numeric),
         ('alerta', 40, 80, 120),
         ('alerta_maximo', 60, 120, 180)
$$;

-- Limiares em uso pelo cliente: o que ele salvou, senão a referência
create or replace function private.org_limits(p_org uuid)
returns table (perfil text, nivel alert_level, chuva_1h numeric, chuva_24h numeric, chuva_72h numeric)
language sql stable set search_path = public, extensions as $$
  select p.perfil, r.nivel,
         case when t.org_id is null then r.chuva_1h  else t.chuva_1h  end,
         case when t.org_id is null then r.chuva_24h else t.chuva_24h end,
         case when t.org_id is null then r.chuva_72h else t.chuva_72h end
  from (values ('padrao'), ('muito_alto')) p (perfil)
  cross join reference_thresholds() r
  left join org_thresholds t on t.org_id = p_org and t.perfil = p.perfil and t.nivel = r.nivel
$$;

-- ---------------------------------------------------------------------------
-- Eventos do cliente (o "acontecendo agora" do painel) e fila de e-mail
-- ---------------------------------------------------------------------------
create table if not exists org_events (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references organizations (id) on delete cascade,
  ibge_code      char(7) references municipalities (ibge_code) on delete cascade,
  incident_id    uuid references incidents (id) on delete set null,
  tipo           text not null check (tipo in ('nivel_subiu', 'nivel_desceu', 'ocorrencia_aberta', 'ocorrencia_encerrada')),
  nivel          alert_level not null,
  nivel_anterior alert_level,
  titulo         text not null,
  resumo         text,
  dados          jsonb not null default '{}',
  criado_em      timestamptz not null default now()
);
create index if not exists org_events_idx on org_events (org_id, criado_em desc);
alter table org_events enable row level security;
create policy member_read on org_events for select to authenticated using (private.is_member(org_id));

alter table notifications
  add column if not exists assunto  text,
  add column if not exists corpo    text,
  add column if not exists link     text,
  add column if not exists event_id bigint references org_events (id) on delete set null,
  add column if not exists tentativas int not null default 0;

-- ---------------------------------------------------------------------------
-- Avaliação: nível de cada setor para cada cliente, eventos, e-mails e ocorrências
-- ---------------------------------------------------------------------------
create or replace function private.add_plan_actions(p_incident uuid, p_org uuid, p_nivel alert_level)
returns int language plpgsql set search_path = public, extensions as $$
declare k int;
begin
  -- checklists do nível atingido e dos abaixo dele (quem pula de normal para alerta também precisa dos de atenção)
  insert into incident_actions (incident_id, item_id, texto)
  select p_incident, c.nivel || ':' || (i ->> 'id'), i ->> 'texto'
  from plan_checklists c, jsonb_array_elements(c.itens) i
  where c.org_id = p_org and c.ativo and c.nivel <= p_nivel
  on conflict (incident_id, item_id) do nothing;
  get diagnostics k = row_count;
  return k;
end $$;

create or replace function evaluate_org_levels(p_org uuid default null)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  o record;
  m record;
  primeira boolean;
  inc incidents;
  ev_id bigint;
  n int := 0;
  k int;
  site text := '/painel';
begin
  for o in select org.* from organizations org
           where (p_org is null or org.id = p_org)
             and exists (select 1 from org_municipalities om where om.org_id = org.id)
  loop
    primeira := not exists (select 1 from org_area_level where org_id = o.id);

    drop table if exists _prev;
    create temp table _prev on commit drop as
      select r.ibge_code, max(l.nivel) as nivel
      from org_area_level l join risk_areas r on r.id = l.risk_area_id
      where l.org_id = o.id group by r.ibge_code;

    drop table if exists _setor;
    create temp table _setor on commit drop as
      with lim as (
        select perfil,
               max(chuva_1h)  filter (where nivel = 'atencao') as a1,  max(chuva_24h) filter (where nivel = 'atencao') as a24,
               max(chuva_72h) filter (where nivel = 'atencao') as a72,
               max(chuva_1h)  filter (where nivel = 'alerta') as b1,   max(chuva_24h) filter (where nivel = 'alerta') as b24,
               max(chuva_72h) filter (where nivel = 'alerta') as b72,
               max(chuva_1h)  filter (where nivel = 'alerta_maximo') as c1, max(chuva_24h) filter (where nivel = 'alerta_maximo') as c24,
               max(chuva_72h) filter (where nivel = 'alerta_maximo') as c72
        from private.org_limits(o.id) group by perfil
      ), base as (
        select r.id, r.ibge_code, r.pessoas, mt.chuva_1h, mt.chuva_24h, mt.chuva_72h,
               coalesce(mt.severidade_externa, 'normal') as aviso, lim.*
        from risk_areas r
        join org_municipalities om on om.org_id = o.id and om.ibge_code = r.ibge_code
        left join area_metrics_now mt on mt.risk_area_id = r.id
        join lim on lim.perfil = case when r.grau = 'muito_alto' then 'muito_alto' else 'padrao' end
        where r.ativo and (r.org_id is null or r.org_id = o.id)
      ), calc as (
        select b.*,
               case
                 when b.chuva_1h >= b.c1 or b.chuva_24h >= b.c24 or b.chuva_72h >= b.c72 then 'alerta_maximo'
                 when b.chuva_1h >= b.b1 or b.chuva_24h >= b.b24 or b.chuva_72h >= b.b72 then 'alerta'
                 when b.chuva_1h >= b.a1 or b.chuva_24h >= b.a24 or b.chuva_72h >= b.a72 then 'atencao'
                 else 'normal'
               end::alert_level as nivel_chuva
        from base b
      )
      select id, ibge_code, pessoas,
             greatest(nivel_chuva, case when o.usar_aviso_oficial then aviso else 'normal' end) as nivel,
             jsonb_build_object(
               'por', case when o.usar_aviso_oficial and aviso > nivel_chuva then 'aviso' else 'chuva' end,
               'nivel_chuva', nivel_chuva, 'aviso', aviso,
               'chuva_1h', round(chuva_1h::numeric, 1), 'chuva_24h', round(chuva_24h::numeric, 1),
               'chuva_72h', round(chuva_72h::numeric, 1)) as motivo
      from calc;

    insert into org_area_level (org_id, risk_area_id, nivel, motivo, desde, atualizado_em)
    select o.id, s.id, s.nivel, s.motivo, now(), now() from _setor s
    on conflict (org_id, risk_area_id) do update
      set desde = case when org_area_level.nivel is distinct from excluded.nivel then now() else org_area_level.desde end,
          nivel = excluded.nivel, motivo = excluded.motivo, atualizado_em = now();
    -- setores que saíram (desativados ou município removido do cliente)
    delete from org_area_level l where l.org_id = o.id and not exists (select 1 from _setor s where s.id = l.risk_area_id);

    continue when primeira;  -- primeira avaliação só grava o estado

    for m in
      with novo as (
        select ibge_code, max(nivel) as nivel,
               count(*) filter (where nivel <> 'normal') as setores,
               coalesce(sum(pessoas) filter (where nivel <> 'normal'), 0) as pessoas,
               array_agg(id) filter (where nivel <> 'normal') as areas
        from _setor group by ibge_code
      )
      select n.*, coalesce(p.nivel, 'normal') as antes, mu.nome, mu.uf, mu.slug
      from novo n
      join municipalities mu using (ibge_code)
      left join _prev p using (ibge_code)
      where n.nivel is distinct from coalesce(p.nivel, 'normal')
    loop
      -- Evento no painel
      insert into org_events (org_id, ibge_code, tipo, nivel, nivel_anterior, titulo, resumo, dados)
      values (o.id, m.ibge_code, case when m.nivel > m.antes then 'nivel_subiu' else 'nivel_desceu' end,
              m.nivel, m.antes,
              case when m.nivel = 'normal' then m.nome || ' voltou ao normal'
                   else m.nome || ' ' || case when m.nivel > m.antes then 'subiu para ' else 'baixou para ' end
                        || level_label(m.nivel) end,
              case when m.nivel = 'normal' then 'Estava em ' || level_label(m.antes)
                   else to_char(m.pessoas, 'FM999G999G999') || ' pessoas em ' || m.setores
                        || case when m.setores = 1 then ' setor' else ' setores' end || ' em atenção ou acima' end,
              jsonb_build_object('setores', m.setores, 'pessoas', m.pessoas, 'slug', m.slug))
      returning id into ev_id;
      n := n + 1;

      -- Ocorrência automática
      select * into inc from incidents
       where org_id = o.id and ibge_code = m.ibge_code and status <> 'encerrada' and aberta_por is null;
      if inc.id is null and o.ocorrencia_auto is not null and m.nivel >= o.ocorrencia_auto then
        insert into incidents (org_id, ibge_code, titulo, nivel, areas)
        values (o.id, m.ibge_code, 'Chuva em ' || m.nome || ' (' || level_label(m.nivel) || ')', m.nivel,
                coalesce(m.areas, '{}'))
        returning * into inc;
        insert into incident_events (incident_id, tipo, descricao, dados)
        values (inc.id, 'aberta', 'Ocorrência aberta automaticamente: ' || m.nome || ' entrou em ' || level_label(m.nivel),
                jsonb_build_object('nivel', m.nivel, 'setores', m.setores, 'pessoas', m.pessoas));
        k := private.add_plan_actions(inc.id, o.id, m.nivel);
        if k > 0 then
          insert into incident_events (incident_id, tipo, descricao, dados)
          values (inc.id, 'checklist', k || ' itens do plano de contingência para cumprir', jsonb_build_object('itens', k));
        end if;
        insert into org_events (org_id, ibge_code, incident_id, tipo, nivel, titulo, resumo)
        values (o.id, m.ibge_code, inc.id, 'ocorrencia_aberta', m.nivel, 'Ocorrência aberta em ' || m.nome,
                'Abriu sozinha ao chegar em ' || level_label(m.nivel));
        n := n + 1;
      elsif inc.id is not null then
        update incidents set nivel = m.nivel,
               areas = array(select distinct unnest(inc.areas || coalesce(m.areas, '{}'))),
               status = case when m.nivel = 'normal' then 'monitorando'
                             when inc.status = 'monitorando' then 'aberta' else inc.status end
         where id = inc.id;
        insert into incident_events (incident_id, tipo, descricao, dados)
        values (inc.id, 'nivel_alterado',
                case when m.nivel = 'normal' then 'Voltou ao normal. Encerre a ocorrência quando a situação estiver resolvida.'
                     else 'Nível ' || case when m.nivel > m.antes then 'subiu' else 'baixou' end
                          || ' de ' || level_label(m.antes) || ' para ' || level_label(m.nivel) end,
                jsonb_build_object('de', m.antes, 'para', m.nivel, 'setores', m.setores, 'pessoas', m.pessoas));
        if m.nivel > m.antes then
          k := private.add_plan_actions(inc.id, o.id, m.nivel);
          if k > 0 then
            insert into incident_events (incident_id, tipo, descricao, dados)
            values (inc.id, 'checklist', k || ' itens novos do plano de ' || level_label(m.nivel), jsonb_build_object('itens', k));
          end if;
        end if;
      end if;
      update org_events set incident_id = inc.id where id = ev_id and inc.id is not null;

      -- E-mail: na subida para um nível que o contato quer receber (sem repetir o mesmo nível em 30 min,
      -- exceto alerta máximo) e na volta ao normal de quem estava em alerta ou acima
      insert into notifications (org_id, incident_id, contact_id, canal, destino, template, assunto, corpo, link, event_id)
      select o.id, inc.id, c.id, 'email', c.email,
             case when m.nivel > m.antes then 'nivel_subiu' else 'nivel_normalizou' end,
             case when m.nivel > m.antes
                  then '[' || upper(level_label(m.nivel)) || '] ' || m.nome || ' (' || m.uf || ')'
                  else m.nome || ' (' || m.uf || ') voltou ao normal' end,
             case when m.nivel > m.antes
                  then m.nome || ' passou de ' || level_label(m.antes) || ' para ' || level_label(m.nivel) || '.' || chr(10)
                       || to_char(m.pessoas, 'FM999G999G999') || ' pessoas em ' || m.setores
                       || case when m.setores = 1 then ' setor de risco' else ' setores de risco' end
                       || ' em atenção ou acima.'
                       || case when inc.id is not null then chr(10) || 'Há uma ocorrência aberta com o checklist do plano de contingência.' else '' end
                  else m.nome || ' estava em ' || level_label(m.antes) || ' e voltou ao normal.' end,
             case when inc.id is not null then site || '/ocorrencias/' || inc.id else site end,
             ev_id
      from contacts c
      where c.org_id = o.id and c.ativo and c.email is not null and 'email' = any (c.canais)
        and (
          (m.nivel > m.antes and m.nivel = any (c.niveis)
           and (m.nivel = 'alerta_maximo' or not exists (
                 select 1 from notifications x join org_events e on e.id = x.event_id
                 where x.contact_id = c.id and e.ibge_code = m.ibge_code and e.tipo = 'nivel_subiu'
                   and e.nivel >= m.nivel and x.criado_em > now() - interval '30 minutes')))
          or (m.nivel = 'normal' and m.antes >= 'alerta' and m.antes = any (c.niveis))
        );
    end loop;
  end loop;

  delete from org_events where criado_em < now() - interval '90 days';
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Telas: visão geral (agora com o nível do cliente, eventos e ocorrências abertas)
-- ---------------------------------------------------------------------------
create or replace function org_overview(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with mun as (
    select om.ibge_code from org_municipalities om where om.org_id = p_org and private.is_member(p_org)
  ), am as (
    -- nível do cliente quando já avaliado; antes disso, o de referência
    select r.ibge_code, r.pessoas, coalesce(l.nivel, mt.nivel, 'normal') as nivel
    from risk_areas r join mun using (ibge_code)
    left join area_metrics_now mt on mt.risk_area_id = r.id
    left join org_area_level l on l.org_id = p_org and l.risk_area_id = r.id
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
  ), org as (
    select * from organizations where id = p_org
  )
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'org', (select jsonb_build_object('id', id, 'nome', nome, 'kind', kind, 'slug', slug,
                                      'usar_aviso_oficial', usar_aviso_oficial, 'ocorrencia_auto', ocorrencia_auto)
            from org),
    'municipios', (select coalesce(jsonb_agg(jsonb_build_object(
                      'ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf, 'slug', m.slug,
                      'populacao', m.populacao_2022,
                      'nivel', case when (select usar_aviso_oficial from org)
                                    then greatest(coalesce(p.nivel, 'normal'), coalesce(v.severidade, 'normal'))
                                    else coalesce(p.nivel, 'normal') end,
                      'setores', coalesce(p.setores, 0),
                      'setores_em_nivel', coalesce(p.setores_em_nivel, 0),
                      'pessoas', coalesce(p.pessoas, 0),
                      'pessoas_em_nivel', coalesce(p.pessoas_em_nivel, 0),
                      'chuva_24h', round(c.chuva_24h::numeric, 1),
                      'chuva_72h', round(c.chuva_72h::numeric, 1),
                      'estacoes', coalesce(c.estacoes, 0),
                      'avisos', coalesce(v.avisos, 0))
                    order by coalesce(p.nivel, 'normal') desc, coalesce(p.pessoas_em_nivel, 0) desc, m.nome), '[]')
                   from mun join municipalities m using (ibge_code)
                   left join por_mun p using (ibge_code)
                   left join chuva c using (ibge_code)
                   left join av v using (ibge_code)),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', i.id, 'titulo', i.titulo, 'nivel', i.nivel, 'status', i.status, 'aberta_em', i.aberta_em,
                       'municipio', mu.nome, 'pendentes',
                       (select count(*) from incident_actions a where a.incident_id = i.id and a.status = 'pendente'))
                     order by i.nivel desc, i.aberta_em desc), '[]')
                    from incidents i join municipalities mu using (ibge_code)
                    where i.org_id = p_org and i.status <> 'encerrada'),
    'eventos', (select coalesce(jsonb_agg(to_jsonb(e) order by e.em desc, e.id desc), '[]') from (
                  select e.id, e.tipo, e.nivel, e.nivel_anterior, e.titulo, e.resumo, e.incident_id,
                         e.criado_em as em, mu.slug
                  from org_events e left join municipalities mu using (ibge_code)
                  where e.org_id = p_org and e.criado_em > now() - interval '7 days'
                  order by e.criado_em desc limit 12) e),
    'contatos', (select count(*) from contacts where org_id = p_org and ativo),
    'plano', (select coalesce(sum(jsonb_array_length(itens)), 0) from plan_checklists where org_id = p_org and ativo),
    'alertas_personalizados', exists (select 1 from org_thresholds where org_id = p_org),
    'membros', (select count(*) from memberships where org_id = p_org),
    'gerado_em', now()
  ) end
$$;

-- Nível de cada setor de um município para o cliente (a sala de situação do painel pinta o mapa com ele)
create or replace function org_area_levels(p_org uuid, p_ibge text)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null
              else coalesce(jsonb_object_agg(l.risk_area_id, l.nivel), '{}') end
  from org_area_level l join risk_areas r on r.id = l.risk_area_id
  where l.org_id = p_org and r.ibge_code = p_ibge
$$;

-- ---------------------------------------------------------------------------
-- Telas: alertas (limiares)
-- ---------------------------------------------------------------------------
create or replace function org_alert_settings(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'usar_aviso_oficial', o.usar_aviso_oficial,
    'ocorrencia_auto', o.ocorrencia_auto,
    'personalizado', exists (select 1 from org_thresholds t where t.org_id = p_org),
    'limiares', (select jsonb_agg(jsonb_build_object('perfil', perfil, 'nivel', nivel, 'chuva_1h', chuva_1h,
                                                     'chuva_24h', chuva_24h, 'chuva_72h', chuva_72h)
                                  order by perfil, nivel) from private.org_limits(p_org)),
    'referencia', (select jsonb_agg(to_jsonb(r) order by r.nivel) from reference_thresholds() r),
    'setores', (select jsonb_build_object(
                  'padrao', count(*) filter (where r.grau is distinct from 'muito_alto'),
                  'muito_alto', count(*) filter (where r.grau = 'muito_alto'))
                from risk_areas r join org_municipalities om on om.org_id = p_org and om.ibge_code = r.ibge_code
                where r.ativo and (r.org_id is null or r.org_id = p_org)),
    'agora', (select jsonb_object_agg(nivel, qtd) from (
                select nivel, count(*) as qtd from org_area_level where org_id = p_org group by nivel) x)
  ) end
  from organizations o where o.id = p_org
$$;

-- p_limiares: [{"perfil": "padrao", "nivel": "atencao", "chuva_1h": 20, "chuva_24h": 40, "chuva_72h": 80}, ...]
create or replace function save_alert_settings(p_org uuid, p_limiares jsonb, p_usar_aviso boolean, p_ocorrencia_auto text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare bad text;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar os alertas.' using errcode = 'P0001';
  end if;

  drop table if exists _lim;
  create temp table _lim on commit drop as
    select x.perfil, x.nivel::alert_level as nivel, x.chuva_1h, x.chuva_24h, x.chuva_72h
    from jsonb_to_recordset(p_limiares) as x (perfil text, nivel text, chuva_1h numeric, chuva_24h numeric, chuva_72h numeric)
    where x.perfil in ('padrao', 'muito_alto') and x.nivel in ('atencao', 'alerta', 'alerta_maximo');

  if exists (select 1 from _lim where coalesce(chuva_1h, 1) <= 0 or coalesce(chuva_24h, 1) <= 0 or coalesce(chuva_72h, 1) <= 0) then
    raise exception 'Use valores maiores que zero (ou deixe em branco para não usar aquela janela).' using errcode = 'P0001';
  end if;
  -- cada nível precisa de chuva maior ou igual à do nível de baixo, na mesma janela
  select string_agg(distinct case a.perfil when 'padrao' then 'setores em geral' else 'setores de risco muito alto' end, ', ')
    into bad
  from _lim a join _lim b on b.perfil = a.perfil and b.nivel > a.nivel
  where b.chuva_1h < a.chuva_1h or b.chuva_24h < a.chuva_24h or b.chuva_72h < a.chuva_72h;
  if bad is not null then
    raise exception 'Em %, um nível mais alto está com chuva menor que o de baixo.', bad using errcode = 'P0001';
  end if;

  delete from org_thresholds where org_id = p_org;
  insert into org_thresholds (org_id, perfil, nivel, chuva_1h, chuva_24h, chuva_72h)
  select p_org, perfil, nivel, chuva_1h, chuva_24h, chuva_72h from _lim;

  update organizations
     set usar_aviso_oficial = coalesce(p_usar_aviso, true),
         ocorrencia_auto = case when p_ocorrencia_auto in ('atencao', 'alerta', 'alerta_maximo')
                                then p_ocorrencia_auto::alert_level end
   where id = p_org;

  perform evaluate_org_levels(p_org);
  return org_alert_settings(p_org);
end $$;

-- ---------------------------------------------------------------------------
-- Telas: contatos e e-mails enviados
-- ---------------------------------------------------------------------------
create or replace function org_contacts(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'contatos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', id, 'nome', nome, 'papel', papel, 'email', email, 'niveis', niveis, 'ativo', ativo)
                  order by ativo desc, nome), '[]') from contacts where org_id = p_org),
    'equipe_sem_contato', (select coalesce(jsonb_agg(u.email order by u.email), '[]')
                           from memberships mb join auth.users u on u.id = mb.user_id
                           where mb.org_id = p_org
                             and not exists (select 1 from contacts c where c.org_id = p_org and lower(c.email) = lower(u.email))),
    'enviados', (select coalesce(jsonb_agg(to_jsonb(x) order by x.criado_em desc), '[]') from (
                   select n.id, n.destino, n.assunto, n.status, n.erro, n.criado_em, n.enviado_em
                   from notifications n where n.org_id = p_org order by n.criado_em desc limit 20) x)
  ) end
$$;

create or replace function save_contact(p_org uuid, p_id uuid, p_nome text, p_email text, p_papel text, p_niveis text[])
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_niveis alert_level[];
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar os contatos.' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_nome), '') = '' or coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Informe nome e um e-mail válido.' using errcode = 'P0001';
  end if;
  v_niveis := array(select x::alert_level from unnest(p_niveis) x where x in ('atencao', 'alerta', 'alerta_maximo'));
  if cardinality(v_niveis) = 0 then
    raise exception 'Escolha pelo menos um nível para avisar.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into contacts (org_id, nome, email, papel, niveis, canais)
    values (p_org, trim(p_nome), lower(trim(p_email)), nullif(trim(p_papel), ''), v_niveis, '{email}')
    returning id into v_id;
  else
    update contacts set nome = trim(p_nome), email = lower(trim(p_email)), papel = nullif(trim(p_papel), ''),
                        niveis = v_niveis
     where id = p_id and org_id = p_org returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function delete_contact(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar os contatos.' using errcode = 'P0001';
  end if;
  delete from contacts where id = p_id and org_id = p_org;
end $$;

-- ---------------------------------------------------------------------------
-- Telas: plano de contingência
-- ---------------------------------------------------------------------------
create or replace function org_plan(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_editar', private.has_role(p_org, '{admin,coordenador}'),
    'niveis', (select jsonb_agg(jsonb_build_object(
                  'nivel', n.nivel,
                  'itens', coalesce(c.itens, '[]'),
                  'atualizado_em', c.updated_at) order by n.nivel)
               from (values ('atencao'::alert_level), ('alerta'), ('alerta_maximo')) n (nivel)
               left join plan_checklists c on c.org_id = p_org and c.nivel = n.nivel)
  ) end
$$;

-- Um item por linha; o id vem do texto, então reordenar ou salvar de novo não duplica ações em ocorrências abertas
create or replace function save_plan(p_org uuid, p_nivel text, p_itens text[])
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v jsonb;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar o plano.' using errcode = 'P0001';
  end if;
  if p_nivel not in ('atencao', 'alerta', 'alerta_maximo') then
    raise exception 'Nível inválido.' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', left(md5(lower(t)), 10), 'texto', t) order by ord), '[]') into v
  from (select distinct on (lower(trim(x))) trim(x) as t, ord
        from unnest(p_itens) with ordinality u (x, ord) where trim(x) <> ''
        order by lower(trim(x)), ord) s;
  insert into plan_checklists (org_id, nivel, titulo, itens)
  values (p_org, p_nivel::alert_level, 'Plano: ' || level_label(p_nivel::alert_level), v)
  on conflict (org_id, nivel) do update set itens = excluded.itens, ativo = true;
end $$;

-- ---------------------------------------------------------------------------
-- Telas: ocorrências
-- ---------------------------------------------------------------------------
create or replace function org_incidents(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'pode_abrir', private.has_role(p_org, '{admin,coordenador}'),
    'municipios', (select coalesce(jsonb_agg(jsonb_build_object('ibge', m.ibge_code, 'nome', m.nome, 'uf', m.uf)
                                             order by m.nome), '[]')
                   from org_municipalities om join municipalities m using (ibge_code) where om.org_id = p_org),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', i.id, 'titulo', i.titulo, 'status', i.status, 'nivel', i.nivel,
                       'municipio', m.nome, 'uf', m.uf, 'aberta_em', i.aberta_em, 'encerrada_em', i.encerrada_em,
                       'automatica', i.aberta_por is null,
                       'acoes', (select count(*) from incident_actions a where a.incident_id = i.id),
                       'pendentes', (select count(*) from incident_actions a where a.incident_id = i.id and a.status = 'pendente'))
                     order by i.status = 'encerrada', i.aberta_em desc), '[]')
                    from incidents i join municipalities m using (ibge_code)
                    where i.org_id = p_org)
  ) end
$$;

create or replace function incident_detail(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select case when i.id is null or not private.is_member(i.org_id) then null else jsonb_build_object(
    'id', i.id, 'org_id', i.org_id, 'titulo', i.titulo, 'status', i.status, 'nivel', i.nivel, 'resumo', i.resumo,
    'aberta_em', i.aberta_em, 'encerrada_em', i.encerrada_em, 'automatica', i.aberta_por is null,
    'aberta_por', (select email from auth.users where id = i.aberta_por),
    'municipio', (select jsonb_build_object('nome', nome, 'uf', uf, 'slug', slug) from municipalities where ibge_code = i.ibge_code),
    'pode_editar', private.has_role(i.org_id, '{admin,coordenador}'),
    'pode_marcar', private.has_role(i.org_id, '{admin,coordenador,tecnico}'),
    'pode_anotar', true,
    'setores', (select jsonb_build_object('total', count(*), 'pessoas', coalesce(sum(r.pessoas), 0))
                from risk_areas r where r.id = any (i.areas)),
    'acoes', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', a.id, 'texto', a.texto, 'status', a.status, 'nivel', split_part(a.item_id, ':', 1),
                 'feito_em', a.feito_em, 'feito_por', u.email, 'nota', a.nota)
               order by split_part(a.item_id, ':', 1)::alert_level, a.texto), '[]')
              from incident_actions a left join auth.users u on u.id = a.feito_por where a.incident_id = i.id),
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', e.id, 'tipo', e.tipo, 'descricao', e.descricao, 'em', e.em, 'autor', u.email)
                 order by e.em desc, e.id desc), '[]')
                from incident_events e left join auth.users u on u.id = e.autor where e.incident_id = i.id)
  ) end
  from (select 1) one left join incidents i on i.id = p_id
$$;

create or replace function open_incident(p_org uuid, p_ibge text, p_titulo text, p_nivel text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare inc incidents; k int;
begin
  if not private.has_role(p_org, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem abrir ocorrências.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from org_municipalities where org_id = p_org and ibge_code = p_ibge) then
    raise exception 'Município não acompanhado por este cliente.' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'Dê um título para a ocorrência.' using errcode = 'P0001';
  end if;
  insert into incidents (org_id, ibge_code, titulo, nivel, aberta_por, areas)
  values (p_org, p_ibge, trim(p_titulo), coalesce(nullif(p_nivel, ''), 'atencao')::alert_level, auth.uid(),
          array(select l.risk_area_id from org_area_level l join risk_areas r on r.id = l.risk_area_id
                where l.org_id = p_org and r.ibge_code = p_ibge and l.nivel <> 'normal'))
  returning * into inc;
  insert into incident_events (incident_id, tipo, descricao, autor)
  values (inc.id, 'aberta', 'Ocorrência aberta à mão em ' || level_label(inc.nivel), auth.uid());
  k := private.add_plan_actions(inc.id, p_org, inc.nivel);
  if k > 0 then
    insert into incident_events (incident_id, tipo, descricao, dados)
    values (inc.id, 'checklist', k || ' itens do plano de contingência para cumprir', jsonb_build_object('itens', k));
  end if;
  return inc.id;
end $$;

-- Mudar status ou nível à mão
create or replace function update_incident(p_id uuid, p_status text, p_nivel text, p_resumo text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare inc incidents; k int;
begin
  select * into inc from incidents where id = p_id;
  if inc.id is null or not private.has_role(inc.org_id, '{admin,coordenador}') then
    raise exception 'Só admin ou coordenação podem mudar a ocorrência.' using errcode = 'P0001';
  end if;
  if p_status is not null and p_status::incident_status <> inc.status then
    update incidents set status = p_status::incident_status,
           encerrada_em = case when p_status = 'encerrada' then now() end,
           resumo = coalesce(nullif(trim(p_resumo), ''), resumo)
     where id = p_id;
    insert into incident_events (incident_id, tipo, descricao, autor)
    values (p_id, 'status', case p_status when 'encerrada' then 'Ocorrência encerrada'
                                          when 'monitorando' then 'Em monitoramento'
                                          else 'Ocorrência reaberta' end
                            || coalesce(': ' || nullif(trim(p_resumo), ''), ''), auth.uid());
    if p_status = 'encerrada' then
      insert into org_events (org_id, ibge_code, incident_id, tipo, nivel, titulo)
      values (inc.org_id, inc.ibge_code, p_id, 'ocorrencia_encerrada', inc.nivel, 'Ocorrência encerrada: ' || inc.titulo);
    end if;
  end if;
  if p_nivel is not null and p_nivel::alert_level <> inc.nivel then
    update incidents set nivel = p_nivel::alert_level where id = p_id;
    insert into incident_events (incident_id, tipo, descricao, autor, dados)
    values (p_id, 'nivel_alterado', 'Nível alterado à mão de ' || level_label(inc.nivel) || ' para ' || level_label(p_nivel::alert_level),
            auth.uid(), jsonb_build_object('de', inc.nivel, 'para', p_nivel));
    if p_nivel::alert_level > inc.nivel then
      k := private.add_plan_actions(p_id, inc.org_id, p_nivel::alert_level);
    end if;
  end if;
end $$;

create or replace function add_incident_note(p_id uuid, p_texto text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_org uuid;
begin
  select org_id into v_org from incidents where id = p_id;
  if v_org is null or not private.is_member(v_org) then
    raise exception 'Ocorrência não encontrada.' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_texto), '') = '' then return; end if;
  insert into incident_events (incident_id, tipo, descricao, autor) values (p_id, 'nota', left(trim(p_texto), 2000), auth.uid());
end $$;

create or replace function set_incident_action(p_action uuid, p_status text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare a incident_actions; v_org uuid;
begin
  select * into a from incident_actions where id = p_action;
  select org_id into v_org from incidents where id = a.incident_id;
  if a.id is null or not private.has_role(v_org, '{admin,coordenador,tecnico}') then
    raise exception 'Sem permissão para marcar ações.' using errcode = 'P0001';
  end if;
  if p_status::action_status = a.status then return; end if;
  update incident_actions
     set status = p_status::action_status,
         feito_por = case when p_status = 'pendente' then null else auth.uid() end,
         feito_em  = case when p_status = 'pendente' then null else now() end
   where id = p_action;
  insert into incident_events (incident_id, tipo, descricao, autor, dados)
  values (a.incident_id, 'acao',
          case p_status when 'feito' then 'Feito: ' when 'nao_aplica' then 'Não se aplica: ' else 'Reaberto: ' end || a.texto,
          auth.uid(), jsonb_build_object('acao', a.id, 'status', p_status));
end $$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke execute on function evaluate_org_levels(uuid) from public, anon, authenticated;
revoke execute on function private.org_limits(uuid), private.add_plan_actions(uuid, uuid, alert_level) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'org_area_levels(uuid, text)', 'org_alert_settings(uuid)', 'save_alert_settings(uuid, jsonb, boolean, text)',
    'org_contacts(uuid)', 'save_contact(uuid, uuid, text, text, text, text[])', 'delete_contact(uuid, uuid)',
    'org_plan(uuid)', 'save_plan(uuid, text, text[])',
    'org_incidents(uuid)', 'incident_detail(uuid)', 'open_incident(uuid, text, text, text)',
    'update_incident(uuid, text, text, text)', 'add_incident_note(uuid, text)', 'set_incident_action(uuid, text)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function reference_thresholds() to anon, authenticated;
