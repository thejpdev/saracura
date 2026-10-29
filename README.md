# Saracura

Copiloto de Defesa Civil: cruza chuva, nível de rios e avisos meteorológicos com as áreas de risco
do município, mostra quem está exposto, aciona o plano de contingência e gera a documentação do evento.

Documentação: [docs/README.md](docs/README.md). Regras do projeto e mapa do código: [AGENTS.md](AGENTS.md).

## Estrutura

```
apps/
  web/        Next.js 16: site público (src/app/(site)), painel logado (src/app/painel), APIs (src/app/api)
  worker/     Python: coleta das fontes, validação, regras, avisos por e-mail
packages/
  core/       níveis de risco compartilhados
  ui/         tokens CSS do design
supabase/
  migrations/ schema versionado (PostGIS, catálogo de fontes, RLS, funções)
  tests/      shim do Supabase + teste de fumaça SQL
docs/         índice em docs/README.md
```

## O que já funciona

- **Site público:** página por município, estado e setor, busca, `/agora`, fontes, metodologia, `/status` e `/novidades`
  (lista completa do que foi entregue).
- **Painel logado:** sala de situação, ocorrências com fotos e relatório, plano de contingência, alertas, locais, contatos e equipe.
- **Banco:** 31 migrations no Supabase `saracura-br` (São Paulo), com teste de fumaça em `supabase/tests/10_smoke.sql`.
- **Worker:** CEMADEN, INMET (avisos e previsão), ANA, SGB, ECMWF (chuva prevista), IBGE/CNES (locais) e Atlas de desastres;
  validação, deduplicação, fonte reserva, motor de regras e batida de saúde para o monitor.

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
