-- Saracura · retenção das observações brutas
-- Separada das demais porque remove partições antigas: o Supabase pede confirmação ao aplicar.

-- Remove partições mensais inteiramente mais antigas que a retenção (instantâneo, sem DELETE)
create or replace function drop_old_observation_partitions(p_retain interval default interval '90 days')
returns setof text language plpgsql as $$
declare
  r record;
  cutoff date := date_trunc('month', now() - p_retain)::date;
begin
  for r in
    select c.relname from pg_inherits i
    join pg_class c on c.oid = i.inhrelid
    join pg_class p on p.oid = i.inhparent
    where p.relname = 'observations' and c.relname ~ '^observations_\d{4}_\d{2}$'
  loop
    if to_date(substring(r.relname from '\d{4}_\d{2}$'), 'YYYY_MM') < cutoff then
      execute format('drop table %I', r.relname);
      return next r.relname;
    end if;
  end loop;
end $$;
