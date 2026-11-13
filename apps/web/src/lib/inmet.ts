import { cacheLife } from "next/cache";
import type { Forecast, ForecastPeriod } from "./types";

/*
 * Previsão do INMET buscada na hora da visita, para os municípios que o worker não coleta (só os dos clientes vão
 * para o banco, com os milímetros do ECMWF). Nada é gravado no Supabase: a resposta fica no cache do Next por até
 * 3 horas, o ritmo em que o INMET atualiza, e a página na borda da Cloudflare. Mesma leitura do worker
 * (apps/worker/saracura_worker/previsao.py).
 */

const URL = "https://apiprevmet3.inmet.gov.br/previsao/";
const PERIODOS = ["manha", "tarde", "noite"] as const;
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** sem | possivel | chuva | forte, pelo texto do INMET (igual ao classificar do worker). */
export function classificar(resumo: string | null): ForecastPeriod["chuva"] {
  const t = semAcento(resumo ?? "");
  if (!["chuv", "pancada", "garoa", "trovoada", "temporal", "tempestade"].some((p) => t.includes(p))) return "sem";
  if (t.includes("possibilidade") || t.includes("possivel")) return "possivel";
  if (["forte", "trovoada", "temporal", "tempestade", "intensa"].some((p) => t.includes(p))) return "forte";
  return "chuva";
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Períodos de hoje em diante a partir da resposta do INMET ({ ibge: { "dd/mm/aaaa": {...} } }). */
export function parseInmet(json: unknown, ibge: string, hoje: string): ForecastPeriod[] {
  const dias = (json as Record<string, unknown> | null)?.[ibge];
  if (!dias || typeof dias !== "object") return [];
  const out: ForecastPeriod[] = [];
  for (const [txt, v] of Object.entries(dias as Record<string, Record<string, unknown>>)) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(txt);
    if (!m || !v || typeof v !== "object") continue;
    const dia = `${m[3]}-${m[2]}-${m[1]}`;
    if (dia < hoje) continue;
    const partes = PERIODOS.filter((p) => v[p] && typeof v[p] === "object").map(
      (p) => [p, v[p] as Record<string, unknown>] as const,
    );
    for (const [periodo, p] of partes.length ? partes : ([["dia", v]] as const)) {
      const resumo = texto(p.resumo);
      out.push({
        dia,
        periodo,
        resumo,
        chuva: classificar(resumo),
        temp_min: num(p.temp_min),
        temp_max: num(p.temp_max),
        umidade_min: num(p.umidade_min),
        umidade_max: num(p.umidade_max),
        vento: [texto(p.int_vento), texto(p.dir_vento)].filter(Boolean).join(" ") || null,
        mm: null,
      });
    }
  }
  const ordem = ["manha", "tarde", "noite", "dia"];
  return out.sort((a, b) => a.dia.localeCompare(b.dia) || ordem.indexOf(a.periodo) - ordem.indexOf(b.periodo));
}

export async function getInmetForecast(ibge: string): Promise<Forecast | null> {
  "use cache";
  cacheLife("previsao");
  if (!/^\d{7}$/.test(ibge)) return null;
  try {
    const r = await fetch(URL + ibge, {
      headers: { "User-Agent": "Saracura (+https://saracura.app.br)", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const periodos = parseInmet(await r.json(), ibge, isoDay.format(new Date()));
    if (periodos.length === 0) throw new Error("sem períodos");
    return { coletado_em: new Date().toISOString(), periodos, mm: null };
  } catch (e) {
    console.error(`previsão do INMET ${ibge}: ${e instanceof Error ? e.message : e}`);
    cacheLife("minutes"); // tenta de novo logo, sem prender a falha por 3 h
    return null;
  }
}
