import { cacheLife, cacheTag } from "next/cache";
import { publicClient } from "./supabase";
import type {
  AreaCollection,
  AreaPlace,
  AreaRow,
  DisasterHistory,
  EnsoRow,
  Forecast,
  KitShelter,
  Municipality,
  MunicipalityHit,
  NationalBreakdown,
  NationalOverview,
  PublicEvent,
  RainHistory,
  RecentAlert,
  RiskAreaDetail,
  RiverStation,
  Snapshot,
  SourceRuns24h,
  SourceStatus,
  StationNow,
  SystemStatus,
  UfOverview,
} from "./types";

/*
 * Leituras públicas, em cache no servidor ('coleta': 5 min, o ritmo do worker; ver docs/cache.md): o worker
 * recalcula o estado a cada coleta e a página não precisa ir ao banco a cada visita. As tags permitem invalidar
 * por município quando o worker avisar (revalidateTag) numa etapa futura.
 */

/**
 * Erro de leitura do banco. Fora do build, sobe como sempre. No build, que pré-gera as páginas com o banco "frio" e
 * para no primeiro erro (o tempo do papel anônimo é de 3 s), a página sai sem o dado e com cache de segundos:
 * se refaz no primeiro acesso, já com o banco respondendo.
 */
function falhou<T>(msg: string, vazio: T): T {
  if (process.env.NEXT_PHASE !== "phase-production-build") throw new Error(msg);
  console.warn(`build: ${msg}; a página sai sem este dado e se refaz no primeiro acesso`);
  cacheLife("seconds");
  return vazio;
}

export async function getMunicipality(slug: string): Promise<Municipality | null> {
  "use cache";
  cacheLife("days");
  cacheTag(`municipio:${slug}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db
    .from("municipalities")
    .select("ibge_code, nome, uf, slug, populacao_2022")
    .eq("slug", slug)
    .maybeSingle();
  if (error) return falhou(`municipality ${slug}: ${error.message}`, null);
  return data;
}

export async function getSnapshot(ibge: string): Promise<Snapshot | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("municipality_snapshot", { p_ibge: ibge });
  if (error) return falhou(`snapshot ${ibge}: ${error.message}`, null);
  return data as Snapshot;
}

export async function getAreaFeatures(ibge: string): Promise<AreaCollection | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("risk_area_features", { p_ibge: ibge });
  if (error) return falhou(`areas ${ibge}: ${error.message}`, null);
  return data as AreaCollection;
}

/** Avisos recebidos nas últimas 48 h que tocam o município: base do "o que mudou". */
export async function getRecentAlerts(ibge: string): Promise<RecentAlert[]> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return [];
  const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
  const { data, error } = await db
    .from("external_alerts")
    .select("id, provedor, evento, severidade, inicio, fim, received_at, descricao")
    .contains("ibge_codes", [ibge])
    .gte("received_at", since)
    .order("received_at", { ascending: false })
    .limit(20);
  if (error) return falhou(`alerts ${ibge}: ${error.message}`, []);
  return (data ?? []) as RecentAlert[];
}

/**
 * RPC que tenta de novo uma vez se o tempo esgotar (57014): com o banco "frio" (plano grátis, pouca memória) a 1ª
 * chamada das funções nacionais pode passar dos 3 s do papel anônimo; a 2ª já encontra os dados em memória e leva
 * uns 150 ms. Importa no build, que pré-gera as páginas com o banco frio e para no primeiro erro.
 */
async function rpcPesada(db: NonNullable<ReturnType<typeof publicClient>>, fn: string, args?: Record<string, unknown>) {
  const r = await db.rpc(fn, args);
  return r.error?.code === "57014" ? db.rpc(fn, args) : r;
}

/** Brasil agora: números nacionais, avisos, ranking e pontos do mapa. */
export async function getNationalOverview(): Promise<NationalOverview | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag("brasil");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await rpcPesada(db, "national_overview");
  if (error) return falhou(`national_overview: ${error.message}`, null);
  return data as NationalOverview;
}

/** Busca por nome (sem acento); municípios com setor mapeado vêm primeiro. */
export async function searchMunicipalities(q: string, limit = 8): Promise<MunicipalityHit[]> {
  "use cache";
  cacheLife("hours");
  const db = publicClient();
  if (!db || q.trim().length < 2) return [];
  const { data, error } = await db.rpc("search_municipalities", { p_q: q, p_limit: limit });
  if (error) return falhou(`busca: ${error.message}`, []);
  return (data ?? []) as MunicipalityHit[];
}

export async function getMunicipalityStations(ibge: string): Promise<StationNow[]> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("municipality_stations", { p_ibge: ibge });
  if (error) return falhou(`estacoes ${ibge}: ${error.message}`, []);
  return (data ?? []) as StationNow[];
}

/** Setores do município sem geometria (lista e tabela), já com o nível e a chuva atuais. */
export async function getMunicipalityAreas(ibge: string): Promise<AreaRow[]> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db
    .from("risk_areas")
    .select("id, tipologia, grau, pessoas, domicilios, data_referencia, origem, area_metrics_now(nivel, chuva_24h, chuva_72h)")
    .eq("ibge_code", ibge)
    .eq("ativo", true)
    .limit(2000);
  if (error) return falhou(`setores ${ibge}: ${error.message}`, []);
  type Raw = Omit<AreaRow, "nivel" | "chuva_24h" | "chuva_72h"> & {
    area_metrics_now: { nivel: AreaRow["nivel"]; chuva_24h: number | null; chuva_72h: number | null } | null;
  };
  return ((data ?? []) as unknown as Raw[]).map(({ area_metrics_now: m, ...r }) => ({
    ...r,
    nivel: m?.nivel ?? "normal",
    chuva_24h: m?.chuva_24h == null ? null : Math.round(m.chuva_24h * 10) / 10,
    chuva_72h: m?.chuva_72h == null ? null : Math.round(m.chuva_72h * 10) / 10,
  }));
}

export async function getRiskArea(id: string): Promise<RiskAreaDetail | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`setor:${id}`);
  const db = publicClient();
  if (!db || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await db.rpc("risk_area_detail", { p_id: id });
  if (error) return falhou(`setor ${id}: ${error.message}`, null);
  return (data as RiskAreaDetail | null) ?? null;
}

export async function getSourcesStatus(): Promise<SourceStatus[]> {
  "use cache";
  cacheLife("coleta");
  cacheTag("fontes");
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("sources_status");
  if (error) return falhou(`fontes: ${error.message}`, []);
  return (data ?? []) as SourceStatus[];
}

export const isConfigured = () => publicClient() !== null;

/** Saúde da coleta agora, sem cache: é o que o monitor externo consulta (migration 31). */
export async function getSystemStatus(): Promise<SystemStatus | null> {
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("system_status");
  if (error) {
    console.error(`status: ${error.message}`);
    return null;
  }
  return data as SystemStatus;
}

/** Home: por estado, por tipo de risco e cobertura das estações (migration 14). */
export async function getNationalBreakdown(): Promise<NationalBreakdown | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag("brasil");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await rpcPesada(db, "national_breakdown");
  if (error) return falhou(`national_breakdown: ${error.message}`, null);
  return data as NationalBreakdown;
}

/** Página do estado (migration 14). Nulo para UF inexistente. */
export async function getUfOverview(uf: string): Promise<UfOverview | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`uf:${uf}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await rpcPesada(db, "uf_overview", { p_uf: uf });
  if (error) return falhou(`uf_overview ${uf}: ${error.message}`, null);
  return (data ?? null) as UfOverview | null;
}

/** "Acontecendo agora" (migration 15). Cache curto: o feed muda a cada coleta. Vazio se a migration faltar. */
export async function getRecentEvents(limit = 8, uf: string | null = null, horas = 48): Promise<PublicEvent[]> {
  "use cache";
  cacheLife("aovivo");
  cacheTag("eventos");
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("recent_events", { p_limit: limit, p_uf: uf, p_horas: horas });
  if (error) {
    console.error(`recent_events: ${error.message}`);
    return [];
  }
  return (data ?? []) as PublicEvent[];
}

/** Série de chuva de um município ou setor para os gráficos: 1 ou 3 dias por hora, 30 dias por dia. */
export async function getRainHistory(
  alvo: { ibge?: string; area?: string },
  dias: 1 | 3 | 30 = 3,
): Promise<RainHistory | null> {
  "use cache";
  cacheLife("coleta");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("rain_history", {
    p_ibge: alvo.ibge ?? null,
    p_area: alvo.area ?? null,
    // hora cheia: chamadas na mesma hora caem no mesmo cache
    p_de: new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - (dias * 24 - 1) * 3_600_000).toISOString(),
    p_resolucao: dias === 30 ? "dia" : "hora",
  });
  if (error) {
    // Antes da migration 17 a função não existe: a página segue sem o gráfico.
    console.error(`chuva ${alvo.ibge ?? alvo.area}: ${error.message}`);
    return null;
  }
  return data as RainHistory;
}

/**
 * Chuva do município entre duas datas (ocorrência): de 24 h antes da abertura até o encerramento ou agora.
 * Até 4 dias sai por hora, mais que isso por dia; no máximo os últimos 15 dias do período.
 */
export async function getRainBetween(ibge: string, de: string, ate: string | null): Promise<RainHistory | null> {
  "use cache";
  cacheLife("coleta");
  const db = publicClient();
  if (!db) return null;
  const H = 3_600_000;
  const fim = Math.floor((ate ? Date.parse(ate) : Date.now()) / H) * H;
  const ini = Math.max(Math.floor(Date.parse(de) / H) * H - 24 * H, fim - 15 * 24 * H);
  const { data, error } = await db.rpc("rain_history", {
    p_ibge: ibge,
    p_de: new Date(ini).toISOString(),
    p_ate: new Date(fim).toISOString(),
    p_resolucao: fim - ini > 4 * 24 * H ? "dia" : "hora",
  });
  if (error) {
    console.error(`chuva ${ibge}: ${error.message}`);
    return null;
  }
  return data as RainHistory;
}

/** Coletas das fontes públicas nas últimas 24 h, hora a hora. */
export async function getSourceRuns24h(): Promise<SourceRuns24h | null> {
  "use cache";
  cacheLife("coleta");
  cacheTag("fontes");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("sources_runs_24h");
  if (error) {
    console.error(`coletas 24 h: ${error.message}`);
    return null;
  }
  return data as SourceRuns24h;
}

/** Nível dos rios do município (estações da ANA), sem as cotas de cliente. */
export async function getRiverLevels(ibge: string): Promise<RiverStation[]> {
  "use cache";
  cacheLife("coleta");
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("river_levels", { p_ibge: ibge });
  if (error) {
    // Antes da migration 19 a função não existe: a página segue sem o cartão dos rios.
    console.error(`rios ${ibge}: ${error.message}`);
    return [];
  }
  return (data ?? []) as RiverStation[];
}

/** Previsão do INMET de hoje em diante (só para municípios acompanhados por algum cliente). */
export async function getForecast(ibge: string): Promise<Forecast | null> {
  "use cache";
  cacheLife("coleta");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("municipality_forecast", { p_ibge: ibge });
  if (error) {
    console.error(`previsão ${ibge}: ${error.message}`);
    return null;
  }
  return data as Forecast;
}

/** Escolas e unidades de saúde dentro do setor ou a até 100 m (os locais da equipe só aparecem no painel). */
export async function getAreaPlaces(id: string): Promise<AreaPlace[]> {
  "use cache";
  cacheLife("hours");
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("area_places", { p_area: id });
  if (error) {
    // antes da migration 21 a função não existe: a página só não mostra os locais
    if (error.code !== "PGRST202") console.error(`locais do setor ${id}: ${error.message}`);
    return [];
  }
  return (data ?? []) as AreaPlace[];
}

/** Histórico de desastres do município (Atlas Digital, MIDR). Muda uma vez por ano: cache de horas. */
export async function getDisasters(ibge: string): Promise<DisasterHistory | null> {
  "use cache";
  cacheLife("hours");
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("municipality_disasters", { p_ibge: ibge });
  if (error) {
    // Antes da migration 26 a função não existe: a página segue sem o histórico.
    console.error(`desastres ${ibge}: ${error.message}`);
    return null;
  }
  return data as DisasterHistory;
}

/**
 * Sitemap: municípios com pelo menos um setor de risco mapeado, por estado. Os sem setor mostram pouco
 * além do nome e ficam fora (continuam acessíveis pela busca e pela página do estado).
 */
export async function getSitemapMunicipalities(ufs: string[]): Promise<string[]> {
  "use cache";
  cacheLife("days");
  cacheTag("sitemap");
  const db = publicClient();
  if (!db) return [];
  // um estado por vez: as 27 consultas juntas, com o banco frio do build, esgotam o tempo umas das outras
  const slugs: string[] = [];
  for (const uf of ufs) {
    const { data, error } = await rpcPesada(db, "uf_overview", { p_uf: uf });
    if (error) return falhou(`uf_overview ${uf}: ${error.message}`, slugs);
    const o = data as UfOverview | null;
    slugs.push(...(o?.municipios ?? []).filter((m) => m.setores > 0).map((m) => m.slug));
  }
  return slugs;
}

/** Abrigos que a Defesa Civil publicou no Kit 72 h do município (migration 38). A equipe muda pelo painel. */
export async function getKitShelters(ibge: string): Promise<KitShelter[]> {
  "use cache";
  cacheLife("coleta");
  cacheTag(`kit:${ibge}`);
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db.rpc("kit_shelters", { p_ibge: ibge });
  if (error) {
    // antes da migration 38 a função não existe: o kit sai sem a lista de abrigos
    if (error.code !== "PGRST202") console.error(`abrigos do kit ${ibge}: ${error.message}`);
    return [];
  }
  return (data ?? []) as KitShelter[];
}

/**
 * Índice ONI de El Niño e La Niña (NOAA), um valor por trimestre móvel desde 1950 (migration 38). O worker confere
 * uma vez por semana e a NOAA publica uma vez por mês: cache de dias.
 */
export async function getEnso(): Promise<EnsoRow[]> {
  "use cache";
  cacheLife("days");
  cacheTag("enso");
  const db = publicClient();
  if (!db) return [];
  const { data, error } = await db
    .from("enso_oni")
    .select("ano, mes, anomalia, atualizado_em")
    .order("ano")
    .order("mes")
    .limit(2000);
  if (error) {
    // antes da migration 38 a tabela não existe: as páginas usam a tabela de referência dos episódios
    if (error.code !== "42P01" && error.code !== "PGRST205") console.error(`ONI: ${error.message}`);
    return [];
  }
  return (data ?? []).map((r) => ({ ...r, anomalia: Number(r.anomalia) })) as EnsoRow[];
}
