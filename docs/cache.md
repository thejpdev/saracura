# Cache das páginas públicas

Objetivo: o banco (Supabase, plano grátis) não pode depender de quantas pessoas ou robôs de busca abrem o site.
Em 29/10 o site chegou a ~15 mil consultas por hora, quase todas de robôs pré-gerando páginas, e o banco ficou
sem memória. O cache em memória do Next é por instância do Cloud Run e some quando ela desliga, então não basta.

## As três camadas

```
navegador ──► Cloudflare (proxy.js + cache da borda, 5 min) ──► Cloud Run (cache do Next, 5 min) ──► Supabase
```

1. **Borda da Cloudflare** (`infra/cloudflare/proxy.js`). Página pública pedida por quem não tem sessão fica
   guardada 5 min (`TTL_PAGINA`) em cada ponto da Cloudflare. A visita seguinte, pessoa ou robô, sai dali sem
   chegar ao Cloud Run. O cabeçalho `X-Saracura-Cache` mostra `HIT`, `MISS` ou `BYPASS`.
   - Guarda: HTML e pré-busca do Next (RSC com `_rsc` e `Next-Router-Prefetch`) das páginas públicas; arquivos
     fixos (robots, sitemap, ícones) por 1 h; API só quando o site manda `s-maxage` (`/api/municipios` 1 dia,
     `/api/eventos` 1 min).
   - Nunca guarda: `/painel`, `/entrar`, `/auth`, `/sala`, `/contato`, `/status`, `/api/status`, qualquer
     pedido com cookie de sessão do Supabase (`sb-…-auth-token`), métodos diferentes de GET, respostas com
     `Set-Cookie` ou status diferente de 200, e a navegação RSC que não é pré-busca.
   - A chave inclui a variante (HTML ou RSC) e os cabeçalhos de roteamento do Next, para um pedido forjado não
     gravar uma variante que outro navegador receba. Parâmetros `utm_*`, `fbclid` e `gclid` saem da chave.
   - **Cópia de reserva (24 h):** cada página boa também fica guardada por 24 h. Se o site falhar (erro 5xx,
     sem resposta, aviso de falha marcado com `data-saracura-falha` ou erro de renderização do React), a borda
     mostra essa última cópia boa (`X-Saracura-Cache: STALE`) em vez da mensagem de erro, e não guarda a página
     com falha. Cobre queda da API do Supabase (como em 30/10, erro 521 por horas). O painel não tem reserva:
     depende do login do Supabase.
   - O navegador continua recebendo o `Cache-Control` original do site (o Next manda `no-store` nas páginas com
     parte dinâmica); só a borda guarda.
2. **Cache do Next** (`"use cache"` em `apps/web/src/lib/data.ts`, perfis em `apps/web/next.config.ts`).
   `coleta` (5 min, o ritmo do worker; até 6 h servindo o último dado se o banco cair), `aovivo` (1 min, feed
   "acontecendo agora"), `hours` e `days` para o que quase não muda. Chamadas repetidas na mesma página
   (metadados + corpo) caem na mesma entrada.
3. **Banco**: só recebe o que passou pelas duas camadas acima.

Depois de um deploy, uma página da borda pode apontar para arquivos do deploy anterior por até 5 min. Os arquivos
de `/_next/static` ficam na borda por um ano, o que cobre quase sempre. Se algo quebrar logo após publicar:
Cloudflare → *Caching* → *Configuration* → *Purge Everything*.

## Mapa das consultas públicas

| Página | Leituras (função → RPC ou tabela) | Cache do Next | Tempo medido (29/10) |
|---|---|---|---|
| `/` (Brasil) | `getNationalOverview` → `national_overview`; `getNationalBreakdown` → `national_breakdown`; `getRecentEvents` → `recent_events` | coleta; aovivo | **1,4 s** (overview) |
| `/[municipio]` | `getMunicipality` → `municipalities`; `getSnapshot` → `municipality_snapshot`; `getAreaFeatures` → `risk_area_features`; `getMunicipalityStations` → `municipality_stations`; `getRainHistory` → `rain_history`; `getRiverLevels` → `river_levels`; `getForecast` → `municipality_forecast`; `getDisasters` → `municipality_disasters` | days; coleta; hours (desastres) | snapshot 176 ms, chuva 200 ms, desastres 109 ms |
| `/setor/[id]` | `getRiskArea` → `risk_area_detail`; `getRainHistory` → `rain_history`; `getAreaPlaces` → `area_places` | coleta; hours (locais) | chuva 200 ms, locais 113 ms |
| previsão "Hoje e próximos dias" (`/[municipio]`, `/setor/[id]`) | municípios de clientes: `getForecast` → `municipality_forecast`; os outros: `getInmetForecast`, que busca o INMET na visita, **sem banco** | coleta; previsao (3 h) | |
| `/[municipio]/kit` | `getMunicipality`; `getSnapshot`; `getDisasters`; `getKitShelters` → `kit_shelters` (tag `kit:<ibge>`, renovada quando a equipe publica abrigos) | days; coleta; hours; coleta | |
| `/el-nino`, `/el-nino/[municipio]` | `getEnso` → tabela `enso_oni` (~900 linhas); `getMunicipality`; `getDisasters`. A comparação com os anos de El Niño é cálculo no servidor sobre esses dados | days; hours | |
| `/estado/[uf]` | `getUfOverview` → `uf_overview` | coleta | < 90 ms |
| `/agora`, `/api/eventos` | `getRecentEvents` → `recent_events` | aovivo | < 90 ms |
| `/fontes` | `getSourcesStatus` → `sources_status`; `getSourceRuns24h` → `sources_runs_24h` | coleta | < 90 ms |
| `/busca`, `/api/municipios` | `searchMunicipalities` → `search_municipalities` | hours | < 90 ms |
| `/sitemap.xml` | `getSitemapMunicipalities` → `uf_overview` × 27 estados, um por vez | days | |
| `/status`, `/api/status` | `getSystemStatus` → `system_status` (sem cache, de propósito: é o que o monitor lê) | nenhum | < 90 ms |

## O que vigiar

No Supabase → *Reports* → *Query performance*, ordenar por tempo total. As que mais pesam, nesta ordem:

1. `national_overview` e `national_breakdown` (home): desde a migration 36 o worker calcula e a função só lê a linha
   guardada (~1 ms). Se voltarem a demorar, o worker parou de gravar (`private.brasil_pronto`, coluna `gerado_em`).
2. `rain_history` (município e setor): uma por página, muitas páginas diferentes.
3. `municipality_snapshot` e `risk_area_features` (município).
4. `uf_overview` (estado e sitemap).

Sinais de que o cache não está segurando: muitas chamadas destas por hora (com a borda funcionando, cada página
gera no máximo uma leitura a cada 5 min por ponto da Cloudflare), ou `X-Saracura-Cache: MISS` em pedidos seguidos
para a mesma página.

Limite do plano grátis de Workers: 100 mil pedidos por dia, contando os servidos do cache. Acompanhe em
*Workers & Pages* → `saracura-proxy` → *Metrics*.
