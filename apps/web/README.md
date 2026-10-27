# apps/web · painel do Saracura

Next.js 16 com Cache Components. Lê o Supabase só com a **anon key**, no servidor; o RLS decide o que aparece.

| Rota | O que mostra | Dados |
|---|---|---|
| `/` | Apresentação e lista de municípios com áreas carregadas | `municipalities` (cache de 1 h) |
| `/[municipio]` (ex.: `/petropolis-rj`) | Página pública: nível, áreas, pessoas expostas, chuva, avisos e frescor das fontes | RPC `municipality_snapshot` (cache de minutos) |
| `/sala?m=<slug>` | Sala de situação: mapa das áreas por nível, "o que mudou" em 48 h, saúde das fontes | RPC `risk_area_features`, `external_alerts` |

## Rodar

```bash
npm install                        # na raiz do repositório (npm workspaces)
cp .env.example .env               # preencha SUPABASE_URL e SUPABASE_ANON_KEY
npm run dev                        # abre em http://localhost:3000
```

Sem `SUPABASE_URL`/`SUPABASE_ANON_KEY` as páginas mostram "Banco não configurado" em vez de quebrar.

Outros comandos, também na raiz: `npm run build`, `npm run typecheck`, `npm run lint`.

## Decisões

- **Cache:** leituras em `src/lib/data.ts` com `'use cache'` + `cacheLife` e `cacheTag` (`estado:<ibge>`), para o worker poder invalidar por município. Parâmetros de URL são lidos dentro de `<Suspense>`, então a casca da página é estática e o dado chega em streaming.
- **Frescor:** o HTML em cache traz a hora absoluta; o componente `Freshness` converte para "há 6 min" no navegador.
- **Mapa:** MapLibre com mapa base do OpenFreeMap (sem chave). As cores das áreas vêm dos mesmos tokens CSS (`@saracura/ui/tokens.css`). O worker do MapLibre é copiado para `public/maplibre/` antes de `dev`/`build`.
- **Segurança:** nenhuma chave `service_role` aqui. Ver `docs/seguranca.md`.
