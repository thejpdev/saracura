-- Saracura · Row Level Security
-- Regra geral:
--   * dado público (IBGE, SGB, estações, avisos, métricas) → leitura para todos, inclusive anônimos
--     (alimenta a página pública de cada município); escrita só pelo worker (service_role ignora RLS).
--   * dado de cliente (org_id) → leitura para membros; escrita conforme o papel.

-- Ativa RLS em todas as tabelas do schema public
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename not like 'observations_%'
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Dados públicos: leitura aberta
-- ---------------------------------------------------------------------------
create policy public_read on municipalities   for select using (true);
create policy public_read on variables        for select using (true);
create policy public_read on stations         for select using (true);
create policy public_read on station_latest   for select using (true);
create policy public_read on external_alerts  for select using (true);
create policy public_read on area_metrics_now for select using (true);

-- Observações brutas e agregadas: só usuários autenticados (volume grande, sem uso público)
create policy auth_read on observations for select to authenticated using (true);
create policy auth_read on obs_hourly   for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Território: base pública + dados próprios do cliente
-- ---------------------------------------------------------------------------
create policy read_public_or_member on risk_areas for select
  using (org_id is null or is_member(org_id));
create policy write_own on risk_areas for insert to authenticated
  with check (org_id is not null and origem = 'propria' and has_role(org_id, '{admin,coordenador}'));
create policy update_own on risk_areas for update to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'))
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy delete_own on risk_areas for delete to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'));

create policy read_public_or_member on exposed_assets for select
  using (org_id is null or is_member(org_id));
create policy write_own on exposed_assets for insert to authenticated
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy update_own on exposed_assets for update to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'))
  with check (org_id is not null and has_role(org_id, '{admin,coordenador}'));
create policy delete_own on exposed_assets for delete to authenticated
  using (org_id is not null and has_role(org_id, '{admin,coordenador}'));

-- ---------------------------------------------------------------------------
-- Fontes: públicas visíveis para todos (frescor na página pública); privadas só para o dono
-- ---------------------------------------------------------------------------
create policy read_sources on data_sources for select
  using (owner_org_id is null or is_member(owner_org_id));
create policy write_own_sources on data_sources for insert to authenticated
  with check (owner_org_id is not null and has_role(owner_org_id, '{admin}'));
create policy update_own_sources on data_sources for update to authenticated
  using (owner_org_id is not null and has_role(owner_org_id, '{admin}'))
  with check (owner_org_id is not null and has_role(owner_org_id, '{admin}'));

create policy read_runs on source_runs for select
  using (exists (select 1 from data_sources s where s.id = source_id
                 and (s.owner_org_id is null or is_member(s.owner_org_id))));

-- ---------------------------------------------------------------------------
-- Organização
-- ---------------------------------------------------------------------------
create policy read_own_org on organizations for select to authenticated using (is_member(id));
create policy update_own_org on organizations for update to authenticated
  using (has_role(id, '{admin}')) with check (has_role(id, '{admin}'));

create policy read_own on org_municipalities for select to authenticated using (is_member(org_id));

create policy read_members on memberships for select to authenticated using (is_member(org_id));
create policy admin_members_ins on memberships for insert to authenticated with check (has_role(org_id, '{admin}'));
create policy admin_members_upd on memberships for update to authenticated
  using (has_role(org_id, '{admin}')) with check (has_role(org_id, '{admin}'));
create policy admin_members_del on memberships for delete to authenticated using (has_role(org_id, '{admin}'));

-- ---------------------------------------------------------------------------
-- Operação do cliente
-- ---------------------------------------------------------------------------
-- Leitura para membros; escrita para coordenação
do $$
declare t text;
begin
  foreach t in array array['rules', 'plan_checklists', 'contacts']
  loop
    execute format('create policy member_read on %I for select to authenticated using (is_member(org_id))', t);
    execute format('create policy coord_write on %I for all to authenticated
                    using (has_role(org_id, ''{admin,coordenador}''))
                    with check (has_role(org_id, ''{admin,coordenador}''))', t);
  end loop;
end $$;

create policy member_read on org_area_level for select to authenticated using (is_member(org_id));
create policy member_read on notifications  for select to authenticated using (is_member(org_id));

create policy member_read on incidents for select to authenticated using (is_member(org_id));
create policy coord_insert on incidents for insert to authenticated
  with check (has_role(org_id, '{admin,coordenador}'));
create policy coord_update on incidents for update to authenticated
  using (has_role(org_id, '{admin,coordenador}')) with check (has_role(org_id, '{admin,coordenador}'));

create policy member_read on incident_events for select to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));
create policy member_note on incident_events for insert to authenticated
  with check (tipo = 'nota' and autor = auth.uid()
              and exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));

-- Técnico de campo pode concluir ações; leitura para todos os membros
create policy member_read on incident_actions for select to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id and is_member(i.org_id)));
create policy field_update on incident_actions for update to authenticated
  using (exists (select 1 from incidents i where i.id = incident_id
                 and has_role(i.org_id, '{admin,coordenador,tecnico}')))
  with check (exists (select 1 from incidents i where i.id = incident_id
                      and has_role(i.org_id, '{admin,coordenador,tecnico}')));

create policy admin_read on audit_log for select to authenticated using (has_role(org_id, '{admin}'));
