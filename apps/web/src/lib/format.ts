/** Formatação em pt-BR usada em todas as páginas. "—" significa "sem dado", nunca zero. */

const int = new Intl.NumberFormat("pt-BR");
const one = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const num = (n: number | null | undefined) => (n == null ? "—" : int.format(n));
export const mm = (n: number | null | undefined) => (n == null ? "—" : `${one.format(n)} mm`);
export const pct = (part: number, total: number | null | undefined) =>
  total ? `${one.format((100 * part) / total)}%` : null;

/** 829.090 → "829 mil"; 4.682.138 → "4,7 milhões". Para números grandes em destaque. */
export function compact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${one.format(n / 1_000_000)} ${n >= 2_000_000 ? "milhões" : "milhão"}`;
  if (n >= 10_000) return `${int.format(Math.round(n / 1000))} mil`;
  return int.format(n);
}

const dateFmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});
export const dateTime = (ts: string | null | undefined) => (ts ? dateFmt.format(new Date(ts)) : "—");
export const year = (d: string | null | undefined) => (d ? d.slice(0, 4) : null);

/**
 * O INMET às vezes emite um aviso novo igual a um que ainda está valendo (mesmo evento, nível e fim, outro
 * código). Para a pessoa é o mesmo aviso: mostra só um.
 */
export function avisosUnicos<
  T extends { provedor: string; evento: string | null; severidade: string; fim: string | null },
>(avisos: T[]): T[] {
  const vistos = new Set<string>();
  return avisos.filter((a) => {
    const k = [a.provedor, a.evento, a.severidade, a.fim].join("|");
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/**
 * Latitude e longitude coladas do Google Maps: "-15.2471, -40.2570" (clique com o botão direito no mapa) ou o
 * link do lugar (…!3d-15.2471!4d-40.2570… ou …@-15.2471,-40.2570,17z…).
 */
export function parseLatLon(texto: string): { lat: number; lon: number } | null {
  const s = texto.trim();
  const m =
    s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ??
    s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ??
    s.match(/^(-?\d{1,2}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)$/);
  if (!m) return null;
  const lat = Number(m[1].replace(",", "."));
  const lon = Number(m[2].replace(",", "."));
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}
