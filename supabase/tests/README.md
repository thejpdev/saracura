# Testes do banco

- `00_supabase_shim.sql`: cria o mínimo do Supabase (papéis anon/authenticated/service_role, `auth.users`,
  `auth.uid()`) para testar as migrations num Postgres comum. **Nunca aplicar no Supabase.**
- `10_smoke.sql`: dados de exemplo e asserções. Falha com exceção se algo quebrar.

Requer Postgres 16 com PostGIS e unaccent. Use um banco descartável: os testes do worker
(`SARACURA_TEST_DATABASE_URL`) truncam tabelas.
