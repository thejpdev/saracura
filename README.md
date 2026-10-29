# Saracura

Copiloto de Defesa Civil: cruza chuva, nível de rios e avisos meteorológicos com as áreas de risco
do município, mostra quem está exposto, aciona o plano de contingência e gera a documentação do evento.

Planejamento completo em `../` (pasta `sistema/`: README e documentos 01 a 06).

## Estrutura

```
apps/
  web/        Next.js: página pública por município e sala de situação (PWA de campo na próxima etapa)
  worker/     Python: coleta das fontes, validação, estado atual, regras
packages/
  core/       tipos e regras compartilhados (níveis de risco, frescor)
  ui/         design system (tokens.css; componentes na próxima etapa)
supabase/
  migrations/ schema versionado (PostGIS, catálogo de fontes, RLS, funções)
  tests/      shim do Supabase + teste de fumaça SQL
docs/
  fontes.md     como cadastrar e editar fontes sem programar
  seguranca.md  chaves, papéis, matriz de RLS, auditoria, LGPD, checklist de release
  monitoramento.md  /status, /api/status e o monitor externo que avisa quando a coleta para
```

## O que já funciona (testado localmente, sem Supabase)

- **Banco:** 10 migrations, aplicadas no Supabase `saracura-br` (São Paulo) e testadas num Postgres 16 + PostGIS local; teste de fumaça cobre estado atual,
  exposição, cruzamento com avisos, resumo do município, RLS por cliente e auditoria.
- **Worker:** conectores `rest_json`, `wfs` e `soap_xml`; catálogo com CEMADEN, INMET, ANA e SGB;
  validação (dado do futuro, velho, fisicamente impossível); deduplicação por hash; fonte reserva;
  motor de regras. 23 testes, incluindo coleta ponta a ponta no banco.

- **Painel web:** página pública do município e sala de situação com mapa (ver `apps/web/README.md`).

## Rodar o painel

Requer Node 20.9 ou mais novo. O repositório usa **npm workspaces** (um único `package-lock.json` na raiz).

```bash
npm install          # na raiz; instala apps/web e packages/*
cp .env.example .env # preencha SUPABASE_URL e SUPABASE_ANON_KEY
npm run dev          # http://localhost:3000
```

Também na raiz: `npm run build`, `npm run typecheck`, `npm run lint`.

## Rodar os testes

```bash
# Worker (unitários)
cd apps/worker && pip install -e ".[dev]" && pytest

# Worker + banco: Postgres 16 com PostGIS descartável
psql "$URL" -f supabase/tests/00_supabase_shim.sql
for f in supabase/migrations/*.sql; do psql "$URL" -v ON_ERROR_STOP=1 -f "$f"; done
psql "$URL" -v ON_ERROR_STOP=1 -f supabase/tests/10_smoke.sql     # teste SQL
SARACURA_TEST_DATABASE_URL="$URL" pytest                            # (recriar o banco antes)
```

## Rodar contra o Supabase (quando liberado)

```bash
supabase link --project-ref <ref> && supabase db push      # aplica migrations
export DATABASE_URL=...                                     # ver .env.example
saracura-worker sync-catalog                                # cadastra as fontes públicas
saracura-worker preview --source inmet-avisos               # confere com dado real, sem gravar
saracura-worker loop                                        # produção
```
