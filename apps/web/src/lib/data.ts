import { cacheLife, cacheTag } from "next/cache";
import { publicClient } from "./supabase";
import type { AreaCollection, Municipality, RecentAlert, Snapshot } from "./types";

/*
 * Leituras públicas, todas em cache curto ('minutes'): o worker recalcula o estado a cada coleta
 * e a página não precisa ir ao banco a cada visita. As tags permitem invalidar por município
 * quando o worker avisar (revalidateTag) numa etapa futura.
 */

export async function listMunicipalities(): Promise<Municipality[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("municipios");
  const db = publicClient();
  if (!db) return [];
  // Só municípios que já têm áreas de risco carregadas aparecem na vitrine.
  const { data, error } = await db
    .from("municipalities")
    .select("ibge_code, nome, uf, slug, populacao_2022, risk_areas!inner(id)")
    .eq("risk_areas.ativo", true)
    .limit(1, { referencedTable: "risk_areas" })
    .order("nome")
    .limit(200);
  if (error) throw new Error(`municipalities: ${error.message}`);
  return (data ?? []).map(({ ibge_code, nome, uf, slug, populacao_2022 }) => ({ ibge_code, nome, uf, slug, populacao_2022 }));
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
  if (error) throw new Error(`municipality ${slug}: ${error.message}`);
  return data;
}

export async function getSnapshot(ibge: string): Promise<Snapshot | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("municipality_snapshot", { p_ibge: ibge });
  if (error) throw new Error(`snapshot ${ibge}: ${error.message}`);
  return data as Snapshot;
}

export async function getAreaFeatures(ibge: string): Promise<AreaCollection | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`estado:${ibge}`);
  const db = publicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("risk_area_features", { p_ibge: ibge });
  if (error) throw new Error(`areas ${ibge}: ${error.message}`);
  return data as AreaCollection;
}

/** Avisos recebidos nas últimas 48 h que tocam o município: base do "o que mudou". */
export async function getRecentAlerts(ibge: string): Promise<RecentAlert[]> {
  "use cache";
  cacheLife("minutes");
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
  if (error) throw new Error(`alerts ${ibge}: ${error.message}`);
  return (data ?? []) as RecentAlert[];
}

export const isConfigured = () => publicClient() !== null;
