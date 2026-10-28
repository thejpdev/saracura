-- Saracura · aviso por e-mail quando o rio passa de uma cota
--
-- Até aqui as cotas dos rios (atenção, alerta, alerta máximo, por estação, definidas pelo cliente na tela Alertas)
-- só apareciam nas telas. Agora, a cada coleta, o worker chama evaluate_river_alerts(): compara o nível de agora
-- com as cotas e, quando o rio muda de faixa, grava um evento no painel ("Rio X subiu para alerta") e põe na fila
-- o e-mail para os contatos que recebem aquele nível. As mesmas regras do aviso por chuva:
--   · na subida, para quem marcou o nível; sem repetir a mesma estação no mesmo nível em 30 min (alerta máximo
--     sempre sai);
--   · na volta ao normal, só para quem estava recebendo alerta ou acima.
-- Leitura com mais de 3 h não muda o estado (estação parada não "volta ao normal" sozinha).
-- Ao criar ou mudar as cotas, a primeira avaliação só grava o estado, sem e-mail.

alter table org_events drop constraint if exists org_events_tipo_check;
alter table org_events add constraint org_events_tipo_check
  check (tipo in ('nivel_subiu', 'nivel_desceu', 'ocorrencia_aberta', 'ocorrencia_encerrada', 'rio_subiu', 'rio_desceu'));

alter table station_stages
  add column if not exists nivel       alert_level,       -- nulo: ainda não avaliado (cota nova)
  add column if not exists nivel_desde timestamptz;

-- Cota mudou: avalia de novo do zero, sem e-mail (quem salva a cota já está olhando o rio)
create or replace function private.station_stages_reset() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or (new.atencao_cm, new.alerta_cm, new.alerta_maximo_cm)
                         is distinct from (old.atencao_cm, old.alerta_cm, old.alerta_maximo_cm) then
    new.nivel := null;
    new.nivel_desde := null;
  end if;
  return new;
end $$;
drop trigger if exists station_stages_reset on station_stages;
create trigger station_stages_reset before insert or update on station_stages
  for each row execute function private.station_stages_reset();

create or replace function evaluate_river_alerts()
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  ev_id bigint;
  n int := 0;
  limite numeric;
begin
  for r in
    select c.org_id, c.station_id, c.nivel as antes, c.atencao_cm, c.alerta_cm, c.alerta_maximo_cm,
           s.nome, s.codigo, s.ibge_code, mu.nome as municipio, mu.uf, mu.slug, o.ts, o.valor,
           (select o2.valor from observations o2
             where o2.station_id = s.id and o2.variavel = 'nivel_cm'
               and o2.ts <= o.ts - interval '6 hours' and o2.ts > o.ts - interval '9 hours'
             order by o2.ts desc limit 1) as antes_6h,
           private.river_level(o.valor, c.atencao_cm, c.alerta_cm, c.alerta_maximo_cm) as agora
    from station_stages c
    join stations s on s.id = c.station_id
    join municipalities mu on mu.ibge_code = s.ibge_code
    cross join lateral (
      select o.ts, o.valor from observations o
      where o.station_id = s.id and o.variavel = 'nivel_cm' and o.ts > now() - interval '3 hours'
      order by o.ts desc limit 1
    ) o
  loop
    continue when r.agora is not distinct from r.antes;
    update station_stages set nivel = r.agora, nivel_desde = now()
     where org_id = r.org_id and station_id = r.station_id;
    continue when r.antes is null;  -- primeira avaliação depois de criar ou mudar a cota

    limite := case r.agora when 'alerta_maximo' then r.alerta_maximo_cm when 'alerta' then r.alerta_cm
                           when 'atencao' then r.atencao_cm end;
    insert into org_events (org_id, ibge_code, tipo, nivel, nivel_anterior, titulo, resumo, dados)
    values (r.org_id, r.ibge_code, case when r.agora > r.antes then 'rio_subiu' else 'rio_desceu' end, r.agora, r.antes,
            'Rio em ' || coalesce(r.nome, r.codigo) || ' (' || r.municipio || ') '
              || case when r.agora = 'normal' then 'voltou ao normal'
                      when r.agora > r.antes then 'subiu para ' || level_label(r.agora)
                      else 'baixou para ' || level_label(r.agora) end,
            'Régua em ' || round(r.valor::numeric) || ' cm'
              || case when limite is not null then ' (cota de ' || level_label(r.agora) || ': ' || round(limite) || ' cm)'
                      else '' end
              || case when r.antes_6h is not null
                      then case when r.valor >= r.antes_6h then ', subiu ' else ', desceu ' end
                           || abs(round((r.valor - r.antes_6h)::numeric)) || ' cm em 6 h'
                      else '' end,
            jsonb_build_object('estacao', r.station_id, 'codigo', r.codigo, 'nivel_cm', round(r.valor::numeric),
                               'cota_cm', limite, 'slug', r.slug))
    returning id into ev_id;
    n := n + 1;

    insert into notifications (org_id, contact_id, canal, destino, template, assunto, corpo, link, event_id)
    select r.org_id, c.id, 'email', c.email,
           case when r.agora > r.antes then 'rio_subiu' else 'rio_normalizou' end,
           case when r.agora > r.antes
                then '[' || upper(level_label(r.agora)) || '] Rio em ' || coalesce(r.nome, r.codigo) || ', '
                     || r.municipio || ' (' || r.uf || ')'
                else 'Rio em ' || coalesce(r.nome, r.codigo) || ', ' || r.municipio || ' (' || r.uf || ') voltou ao normal' end,
           case when r.agora > r.antes
                then 'O rio na estação ' || coalesce(r.nome, r.codigo) || ' (' || r.municipio || ') passou de '
                     || level_label(r.antes) || ' para ' || level_label(r.agora) || '.' || chr(10)
                     || 'A régua marca ' || round(r.valor::numeric) || ' cm; a cota de ' || level_label(r.agora)
                     || ' da sua equipe é ' || round(limite) || ' cm.'
                     || case when r.antes_6h is not null and r.valor > r.antes_6h
                             then chr(10) || 'Subiu ' || round((r.valor - r.antes_6h)::numeric) || ' cm nas últimas 6 horas.'
                             else '' end
                else 'O rio na estação ' || coalesce(r.nome, r.codigo) || ' (' || r.municipio || ') estava em '
                     || level_label(r.antes) || ' e voltou ao normal: a régua marca ' || round(r.valor::numeric) || ' cm.' end,
           '/painel/sala?m=' || r.slug,
           ev_id
    from contacts c
    where c.org_id = r.org_id and c.ativo and c.email is not null and 'email' = any (c.canais)
      and (
        (r.agora > r.antes and r.agora = any (c.niveis)
         and (r.agora = 'alerta_maximo' or not exists (
               select 1 from notifications x join org_events e on e.id = x.event_id
               where x.contact_id = c.id and e.tipo = 'rio_subiu' and e.dados ->> 'estacao' = r.station_id::text
                 and e.nivel >= r.agora and x.criado_em > now() - interval '30 minutes')))
        or (r.agora = 'normal' and r.antes >= 'alerta' and r.antes = any (c.niveis))
      );
  end loop;
  return n;
end $$;

revoke execute on function evaluate_river_alerts() from public, anon, authenticated;
revoke execute on function private.station_stages_reset() from public, anon, authenticated;
