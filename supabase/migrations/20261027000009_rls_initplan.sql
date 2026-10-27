-- Saracura · performance de RLS: auth.uid() avaliado uma vez por consulta, não por linha
alter policy member_note on incident_events
  with check (tipo = 'nota' and autor = (select auth.uid())
              and exists (select 1 from incidents i where i.id = incident_id and private.is_member(i.org_id)));
