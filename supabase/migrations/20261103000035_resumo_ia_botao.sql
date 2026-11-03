-- Botão "Gerar resumo agora" na ocorrência.
--
-- Além do worker, a equipe pode pedir o resumo por IA na hora. O pedido passa por request_incident_summary,
-- que confere quem pede e os limites antes de devolver os dados da situação; o site chama o modelo e grava
-- o resultado com save_incident_summary, que só a chave de serviço do site executa (a equipe não consegue
-- gravar um texto como se fosse da IA). Limites, conferidos no banco e não na tela:
--   - um pedido por ocorrência a cada 10 minutos (conta também o resumo que o worker acabou de escrever);
--   - 20 pedidos por cliente a cada 24 horas.

alter table incident_summaries add column if not exists pedido_por uuid references auth.users (id);

create table if not exists incident_summary_requests (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references organizations (id) on delete cascade,
  incident_id uuid not null references incidents (id) on delete cascade,
  user_id     uuid references auth.users (id),
  pedido_em   timestamptz not null default now()
);
create index if not exists incident_summary_requests_org_idx on incident_summary_requests (org_id, pedido_em desc);
create index if not exists incident_summary_requests_inc_idx on incident_summary_requests (incident_id, pedido_em desc);
alter table incident_summary_requests enable row level security;  -- sem policy: só as funções abaixo leem e gravam
revoke all on incident_summary_requests from anon, authenticated;

create or replace function request_incident_summary(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare inc incidents; ultimo timestamptz; n int;
begin
  select * into inc from incidents where id = p_id;
  if inc.id is null or not private.has_role(inc.org_id, '{admin,coordenador,tecnico}') then
    raise exception 'Só a equipe do cliente pode pedir o resumo.' using errcode = 'P0001';
  end if;
  if inc.status = 'encerrada' or inc.nivel = 'normal' then
    raise exception 'O resumo é só para ocorrências abertas acima do normal.' using errcode = 'P0001';
  end if;
  -- dois cliques ao mesmo tempo esperam um pelo outro e o segundo cai no limite
  perform pg_advisory_xact_lock(hashtext('resumo-ia:' || inc.org_id::text));
  select greatest(
           (select max(pedido_em) from incident_summary_requests where incident_id = p_id),
           (select max(gerado_em) from incident_summaries where incident_id = p_id and status = 'ok'))
    into ultimo;
  if ultimo > now() - interval '10 minutes' then
    raise exception 'O resumo desta ocorrência foi feito há pouco. Peça de novo em % min.',
      greatest(1, ceil(extract(epoch from (ultimo + interval '10 minutes' - now())) / 60)::int)
      using errcode = 'P0001';
  end if;
  select count(*) into n from incident_summary_requests
  where org_id = inc.org_id and pedido_em > now() - interval '24 hours';
  if n >= 20 then
    raise exception 'O limite de 20 resumos pedidos em 24 horas foi atingido. O resumo automático continua.'
      using errcode = 'P0001';
  end if;
  insert into incident_summary_requests (org_id, incident_id, user_id) values (inc.org_id, p_id, auth.uid());
  return jsonb_build_object('nivel', inc.nivel, 'contexto', private.incident_ai_context(p_id));
end $$;
revoke execute on function request_incident_summary(uuid) from public, anon;
grant execute on function request_incident_summary(uuid) to authenticated;

create or replace function save_incident_summary(
  p_id uuid, p_nivel text, p_resumo text, p_passos text[], p_modelo text, p_contexto jsonb, p_pedido_por uuid
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare inc incidents;
begin
  select * into inc from incidents where id = p_id;
  if inc.id is null then raise exception 'ocorrência não encontrada'; end if;
  insert into incident_summaries (incident_id, org_id, nivel, status, resumo, passos, modelo, contexto, pedido_por)
  values (p_id, inc.org_id, p_nivel::alert_level, 'ok', p_resumo, coalesce(p_passos, '{}'), p_modelo,
          coalesce(p_contexto, '{}'), p_pedido_por)
  on conflict (incident_id, nivel) do update set status = 'ok', resumo = excluded.resumo, passos = excluded.passos,
    modelo = excluded.modelo, contexto = excluded.contexto, erro = null, gerado_em = now(),
    pedido_por = excluded.pedido_por, tentativas = incident_summaries.tentativas + 1;
  insert into incident_events (incident_id, tipo, descricao, dados, autor)
  values (p_id, 'resumo_ia', 'Resumo da situação em ' || level_label(p_nivel::alert_level) || ' (IA): ' || p_resumo,
          jsonb_build_object('nivel', p_nivel, 'modelo', p_modelo, 'passos', to_jsonb(coalesce(p_passos, '{}')),
                             'pedido', true),
          p_pedido_por);
end $$;
revoke execute on function save_incident_summary(uuid, text, text, text[], text, jsonb, uuid) from public, anon, authenticated;
grant execute on function save_incident_summary(uuid, text, text, text[], text, jsonb, uuid) to service_role;
