-- Resumo da situação escrito por IA em cada ocorrência.
--
-- Quando uma ocorrência abre ou muda de nível, o worker monta os dados da situação
-- (private.incident_ai_context), pede a um modelo de linguagem um resumo curto e os próximos passos do
-- plano e grava aqui: um resumo por ocorrência e nível. Os dados enviados ao modelo ficam guardados em
-- "contexto", para conferir de onde saiu cada frase. Sem chave de API configurada, nada é gerado.

create table if not exists incident_summaries (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents (id) on delete cascade,
  org_id      uuid not null references organizations (id) on delete cascade,
  nivel       alert_level not null,
  status      text not null default 'ok' check (status in ('ok', 'falhou')),
  resumo      text,
  passos      text[] not null default '{}',
  modelo      text,
  contexto    jsonb not null default '{}',
  erro        text,
  tentativas  int not null default 1,
  gerado_em   timestamptz not null default now(),
  unique (incident_id, nivel),
  check (status = 'falhou' or resumo is not null)
);
create index if not exists incident_summaries_org_idx on incident_summaries (org_id, gerado_em desc);
alter table incident_summaries enable row level security;
drop policy if exists member_read on incident_summaries;
create policy member_read on incident_summaries for select to authenticated using (private.is_member(org_id));
revoke all on incident_summaries from anon;
grant select on incident_summaries to authenticated;

-- Os dados da situação que o modelo recebe: só o que o painel já mostra para a ocorrência.
create or replace function private.incident_ai_context(p_id uuid)
returns jsonb language sql stable set search_path = public, extensions as $$
  with i as (select * from incidents where id = p_id),
  setor as (
    select r.id, r.tipologia, r.grau, r.pessoas, l.nivel, l.motivo
    from i
    join org_area_level l on l.org_id = i.org_id
    join risk_areas r on r.id = l.risk_area_id and r.ibge_code = i.ibge_code
    where l.nivel <> 'normal'
  )
  select jsonb_build_object(
    'ocorrencia', jsonb_build_object('titulo', i.titulo, 'nivel', i.nivel, 'status', i.status,
                                     'aberta_em', i.aberta_em, 'automatica', i.aberta_por is null),
    'municipio', (select jsonb_build_object('nome', m.nome, 'uf', m.uf) from municipalities m
                  where m.ibge_code = i.ibge_code),
    'setores_em_nivel', jsonb_build_object(
       'total', (select count(*) from setor),
       'pessoas', (select coalesce(sum(pessoas), 0) from setor),
       'por_nivel', (select coalesce(jsonb_object_agg(nivel, n), '{}')
                     from (select nivel, count(*) as n from setor group by nivel) x),
       'aviso_oficial', (select max((motivo ->> 'aviso')::alert_level) from setor
                         where motivo ->> 'aviso' <> 'normal'),
       'chuva_max', (select jsonb_build_object(
                        'mm_1h', max((motivo ->> 'chuva_1h')::numeric),
                        'mm_24h', max((motivo ->> 'chuva_24h')::numeric),
                        'mm_72h', max((motivo ->> 'chuva_72h')::numeric)) from setor),
       'maiores', (select coalesce(jsonb_agg(jsonb_build_object(
                      'tipo', s.tipologia, 'grau', s.grau, 'pessoas', s.pessoas, 'nivel', s.nivel,
                      'motivo', s.motivo ->> 'por')), '[]')
                   from (select * from setor order by nivel desc, pessoas desc nulls last limit 8) s)),
    'locais_em_risco', (select coalesce(jsonb_agg(jsonb_build_object(
                           'tipo', x ->> 'tipo', 'nome', x ->> 'nome', 'dentro_do_setor', (x ->> 'dentro')::boolean,
                           'nivel', x ->> 'nivel')), '[]')
                        from (select x from jsonb_array_elements(private.places_at_risk(i.org_id, i.ibge_code)) x
                              limit 12) p),
    'plano_pendente', (select coalesce(jsonb_agg(jsonb_build_object(
                          'nivel', split_part(a.item_id, ':', 1), 'acao', a.texto)
                          order by split_part(a.item_id, ':', 1)::alert_level desc, a.texto), '[]')
                       from incident_actions a where a.incident_id = i.id and a.status = 'pendente'),
    'plano_feito', (select count(*) from incident_actions a where a.incident_id = i.id and a.status <> 'pendente')
  )
  from i
$$;
revoke execute on function private.incident_ai_context(uuid) from public, anon, authenticated;

-- Detalhe da ocorrência, agora com os resumos da IA (mais novo primeiro)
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
                   'id', e.id, 'tipo', e.tipo, 'descricao', e.descricao, 'em', e.em, 'autor', u.email,
                   'foto', e.dados->>'foto')
                 order by e.em desc, e.id desc), '[]')
                from incident_events e left join auth.users u on u.id = e.autor where e.incident_id = i.id),
    'fotos', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', f.id, 'path', f.path, 'legenda', f.legenda, 'acao', f.action_id, 'em', f.criada_em,
                 'autor', u.email,
                 'pode_apagar', private.has_role(i.org_id, '{admin,coordenador}')
                                or (f.autor = auth.uid() and private.has_role(i.org_id, '{tecnico}')))
               order by f.criada_em), '[]')
              from incident_photos f left join auth.users u on u.id = f.autor where f.incident_id = i.id),
    'resumos_ia', (select coalesce(jsonb_agg(jsonb_build_object(
                      'nivel', s.nivel, 'resumo', s.resumo, 'passos', to_jsonb(s.passos), 'modelo', s.modelo,
                      'gerado_em', s.gerado_em)
                    order by s.gerado_em desc), '[]')
                   from incident_summaries s where s.incident_id = i.id and s.status = 'ok')
  ) end
  from (select 1) one left join incidents i on i.id = p_id
$$;
