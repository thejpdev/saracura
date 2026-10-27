# 03 · Arquitetura, banco de dados, cache e módulos reutilizáveis

## 1. Visão geral

```
 Fontes públicas                Worker de ingestão (Python)            Supabase (São Paulo, sa-east-1)
 ─────────────────              ──────────────────────────             ─────────────────────────────────
 CEMADEN  ─┐                    agendador (a cada 5–15 min)            Postgres + PostGIS
 INMET    ─┤  HTTP com retry →  adaptadores por fonte          ──────→   brutos → normalizados → "estado atual"
 ANA      ─┤                    normalização (UTC, IBGE, unidades)       regras / ocorrências / auditoria
 SGB      ─┤                    motor de regras → ocorrências          Auth (multi-cliente com RLS)
 IBGE     ─┘                                                           Realtime (empurra mudanças ao painel)
                                                                        Storage (PDFs, fotos de campo)
                                                                              │
                     Next.js (painel web + PWA de campo) ←────────────────────┘
                        │  Mapa (MapLibre) · Sala de situação · Ocorrências · Relatórios
                        └→ Copiloto IA (Claude API, com ferramentas que consultam o banco)
                        └→ Notificações (e-mail, WhatsApp, SMS, push)
```

**Princípios**

1. **O painel nunca consulta o governo.** Tudo passa pela ingestão e vira tabela local. Se o INMET cair às 3h da manhã, o painel continua de pé mostrando o último dado e há quanto tempo ele chegou.
2. **O pesado é feito uma vez, na ingestão.** Depois de cada rodada, o worker recalcula o "estado atual" de cada área de risco. A tela só lê esse resultado pronto.
3. **Pouca peça móvel.** Um app Next, um worker Python e o Supabase. Sem Kubernetes, sem Kafka, sem Redis no MVP.
4. **Portável.** Usar Postgres "puro" (PostGIS, particionamento nativo, funções SQL). Se uma prefeitura exigir hospedagem própria, o Supabase é open source e pode rodar no servidor dela.
5. **Tudo é auditável.** Quem viu o alerta, quem marcou o item do plano, a que horas. Para governo isso vale tanto quanto o mapa.

## 2. Componentes

| Componente | Tecnologia | Onde roda | Por quê |
|---|---|---|---|
| Painel web + PWA | Next.js (App Router), TypeScript, MapLibre GL, TanStack Query | Vercel (ou container próprio) | Sua stack; PWA cobre o técnico de campo sem app nativo. |
| API / server actions | Route handlers do Next + funções SQL (RPC) no Supabase | junto do Next | Evita um backend Node separado no MVP. Um serviço Node só entra se as notificações crescerem. |
| Worker de ingestão + regras | Python 3.12, httpx, pydantic, shapely/geopandas só onde precisar | Container pequeno (Railway, Fly.io ou VPS no Brasil) | Python é melhor para geo e ciência de dados e prepara o terreno para modelos preditivos. **Não** usar Edge Functions para isso: têm limite de tempo e rodam em Deno. |
| Fila e agendamento | `pg_cron` + `pgmq` (ambos existem no Supabase) ou APScheduler no worker | Supabase / worker | Fila dentro do Postgres: menos uma infraestrutura. |
| Mapas base e camadas estáticas | PMTiles (setores SGB, malhas IBGE) num CDN/Storage | CDN | Geometria pesada como arquivo estático; o banco só serve o que muda. |
| Copiloto IA | Claude API com *tool use* chamando funções SQL seguras | Next (servidor) | Ele só lê dados por funções aprovadas: não inventa números. |
| Notificações | Abstração de canal; e-mail (Resend/SES), WhatsApp (API oficial via provedor), SMS | worker | Os canais trocam, a interface fica. |
| PDFs | Template HTML → PDF (Playwright ou react-pdf) | worker | Boletins e relatório pós-evento. |

## 3. Modelo de dados (núcleo)

```
organizations        (id, nome, tipo: prefeitura|consorcio|empresa, plano)
org_municipalities   (org_id, ibge_code)                        -- um consórcio cobre vários municípios
memberships          (user_id, org_id, papel: coordenador|tecnico|gestor|leitura)

municipalities       (ibge_code PK, nome, uf, geom, populacao_2022)
risk_areas           (id, org_id NULL=base pública, ibge_code, origem: sgb|propria, tipologia,
                      grau_risco, pessoas, domicilios, data_referencia, geom)
exposed_assets       (id, tipo: escola|saude|abrigo|ponte|empresa_ativo, nome, geom, origem)

stations             (id, fonte, codigo_fonte, tipo, geom, ibge_code, ativa)
observations         (station_id, ts UTC, variavel: chuva|nivel|vazao, valor)   -- particionada por mês
obs_hourly           (station_id, hora, variavel, soma/min/max)                  -- rollup permanente
external_alerts      (id, fonte, codigo_cap, severidade, inicio, fim, geom, ibge_codes[])

area_state_now       (risk_area_id, chuva_1h, _24h, _72h, nivel_rio, alertas_externos[],
                      nivel_calculado, atualizado_em, frescor_por_fonte jsonb)
thresholds           (org_id, escopo, regra jsonb, nivel_resultante)
incidents            (id, org_id, status, nivel, abertura, encerramento, areas[], resumo)
plan_checklists      (org_id, nivel, itens jsonb)          -- o plano de contingência digital
incident_actions     (incident_id, item, feito_por, feito_em, nota, fotos[])
notifications        (incident_id, canal, destino, status, enviado_em)
audit_log            (org_id, user_id, acao, entidade, antes, depois, em)
source_health        (fonte, ultima_coleta_ok, ultimo_erro, latencia_ms, registros)
```

Isolamento por cliente com **RLS** (`org_id` em todas as tabelas de cliente). Dados públicos (estações, observações, setores SGB) são compartilhados entre todos os clientes: coletados uma vez, usados por todos. Isso é o que torna o custo por cliente muito baixo.

## 4. Supabase dá conta? (avaliação franca)

**Sim, com folga para o MVP e para os primeiros ~50 clientes,** se três regras forem seguidas. Ele não dá conta se for usado de forma ingênua.

**Estimativa de volume**

| Cenário | Leituras/dia | Linhas/ano | Tamanho/ano (com índices) |
|---|---|---|---|
| Piloto: 1–5 municípios, ~100 estações, 15 min | ~10 mil | ~3,5 milhões | < 1 GB |
| 50 municípios, ~1.000 estações | ~100 mil | ~35 milhões | ~4–6 GB |
| Brasil inteiro (~5.000+ estações, 10 min) | ~700 mil | ~260 milhões | ~30–40 GB |

**As três regras**

1. **Bruto vive 90 dias, agregado vive para sempre.** Leituras de 10–15 min ficam em `observations` (particionada por mês; apagar partição velha é instantâneo). Um job faz o rollup para `obs_hourly`, e as partições antigas vão para Parquet no Storage, para análise e treino de modelo. Assim o banco fica em poucos GB mesmo cobrindo o país.
2. **Workers fora do Supabase.** Ingestão, regras, PDFs e IA rodam no worker Python. O Supabase é banco, auth, realtime e storage.
3. **Geometria pesada como arquivo.** Setores e malhas viram PMTiles no CDN. O banco faz os cruzamentos espaciais (`ST_Intersects`), não serve mapa.

**Pontos de atenção**

- **TimescaleDB:** o Supabase descontinuou a extensão nas versões novas do Postgres. Não dependa dela; use particionamento nativo.
- **Plano Free pausa** o projeto após 1 semana sem uso. Serve só para desenvolvimento.
- **Certificações (SOC2/ISO 27001)** só no plano Team (US$ 599/mês). Prefeituras quase nunca exigem isso. O que pedem é **LGPD e dados no Brasil**: usar a região **São Paulo (sa-east-1)**.
- **Prendimento (lock-in):** o maior acoplamento é o Auth. Mantenha a lógica de permissão em RLS/SQL e não espalhe o SDK do Supabase pelo código: use um módulo `db` próprio.
- **Edge Functions** têm limite de tempo de execução. Não use para ingestão.

**Custo estimado (preços da página do Supabase em 27/10/2026)**

| Fase | Configuração | Custo/mês |
|---|---|---|
| Desenvolvimento | Free | US$ 0 |
| Piloto (1–5 clientes) | Pro US$ 25 + compute Small US$ 15 (US$ 10 de crédito já incluso no Pro) | **~US$ 30–40** (~R$ 170–230) |
| Tração (10–50 clientes) | Pro + compute Medium (4 GB) + disco extra | **~US$ 80–100** |
| Com backup point-in-time (recomendado quando houver contrato) | + PITR 7 dias | **+US$ 100** |

Somando worker (~US$ 5–20), Vercel (Free/Pro US$ 20) e IA (centavos por boletim), um piloto roda por **menos de R$ 500/mês**. Um único contrato municipal pequeno paga isso muitas vezes.

## 5. Estratégia de cache

O "cache" principal deste sistema não é Redis: é **calcular uma vez na ingestão e servir pronto**.

| Camada | O que guarda | Validade | Como invalida |
|---|---|---|---|
| 1. Coleta | Resposta bruta de cada fonte, com hash | por fonte (abaixo) | Se o hash não mudou, nada é reprocessado. Upsert idempotente por (fonte, estação, horário). |
| 2. Frescor por fonte | Intervalo de coleta | CEMADEN 10 min · ANA 15 min · avisos INMET 5 min · estações INMET 60 min · SGB semanal · IBGE anual (carga inicial) | Tabela `source_health`; alerta interno se a fonte atrasar 3× o intervalo. |
| 3. Estado atual | `area_state_now` e "estado atual" por estação | até a próxima coleta | Recalculado pelo worker após cada rodada. As telas leem só isto. |
| 4. Tempo real | Mudanças de nível, novas ocorrências | — | Supabase Realtime empurra para o painel; o cliente invalida só a consulta afetada (TanStack Query). |
| 5. Servidor/CDN | Páginas públicas (boletim, painel do cidadão), camadas estáticas | ISR com tag | `revalidateTag('municipio:3550308')` disparado pelo worker. PMTiles com cache longo e nome versionado. |
| 6. IA | Contexto fixo do município e do plano | 5 min a 1 h | *Prompt caching* da API para o contexto grande; resposta guardada por (pergunta, versão do estado). |
| 7. Degradação | Último dado válido | sempre | Se a fonte cai, mostra o último valor com selo "há 47 min" e cor de aviso. Nunca uma tela vazia. |

Redis (Upstash) só entra se surgir necessidade de rate limit ou fila de alta vazão. Não é necessário para começar.

## 6. Módulos e funções reutilizáveis

Estrutura do código futuro (`sistema/saracura/`):

```
saracura/
  apps/
    web/            Next.js: painel, PWA de campo, páginas públicas
    worker/         Python: ingestão, regras, notificações, PDFs
  packages/
    core/           tipos e esquemas (zod) compartilhados; gerar JSON Schema → pydantic
    ui/             design system (componentes abaixo)
    geo/            utilitários de mapa no front (camadas, legendas, estilos)
  supabase/
    migrations/     SQL versionado: tabelas, RLS, funções
    seed/           municípios IBGE, setores SGB iniciais
  docs/
```

**Worker (Python)**

| Módulo | Responsabilidade | Interface |
|---|---|---|
| `http` | Cliente único com timeout, retry exponencial, *circuit breaker*, arquivo da resposta bruta | `fetch(url, *, ttl, source)` |
| `adapters/<fonte>` | Um por fonte; mesmo contrato para todas | `collect(since) -> RawBatch` · `parse(raw) -> list[Observation \| Alert \| Area]` · `health()` |
| `normalize` | Fuso para UTC, unidades, códigos IBGE, deduplicação de estações entre fontes | funções puras |
| `rules` | Motor de regras declarativo (JSON por cliente). Ex.: `chuva_72h > 80 E grau_risco >= alto → ALERTA` | `evaluate(area_state, rules) -> Nivel` (puro, 100% testável) |
| `incidents` | Abre, escala e encerra ocorrências; dispara o checklist do plano | `open_or_update(org, areas, nivel)` |
| `notify` | Canal abstrato + templates + registro de entrega | `send(channel, to, template, data)` |
| `reports` | Boletim, relatório pós-evento, pacote para o S2iD | `render(template, incident) -> PDF` |

**Banco (funções SQL, chamadas pelo front, pelo worker e pela IA)**

- `exposure_in(geom)` → pessoas, domicílios, escolas, unidades de saúde e abrigos dentro de uma área.
- `areas_hit_by_alert(alert_id)` → áreas de risco que cruzam um aviso do INMET.
- `rain_accumulated(area_id, horas)` → chuva acumulada na área (interpolação das estações próximas).
- `stations_near(geom, raio_km)`.
- `municipality_snapshot(ibge)` → o resumo de uma tela: nível geral, áreas em alerta, pessoas expostas, frescor das fontes.

Essas mesmas funções são as **ferramentas do copiloto IA**. Ele responde "quantas escolas estão em área de alerta agora?" chamando `exposure_in`, e cita fonte e horário.

**Front (`packages/ui`)**

`RiskLevelBadge` · `FreshnessTag` ("há 6 min · CEMADEN") · `ExposureCard` · `IncidentTimeline` · `ChecklistItem` (com responsável e hora) · `KpiTile` · `MapLayerToggle` · `SourceAttribution` · `AuditTrail`.

## 7. Segurança e responsabilidade

- LGPD: dados pessoais só de usuários e contatos de alerta; criptografia em repouso (padrão do Supabase); termo de tratamento no contrato.
- **O sistema apoia a decisão; não substitui o alerta oficial.** Isso fica escrito no produto e no contrato. Toda recomendação mostra a regra e os dados que a geraram.
- Backups diários (padrão) e PITR quando houver contrato.
