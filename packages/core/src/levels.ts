/**
 * Níveis de risco e graus de setor: fonte única para web, PDFs e copiloto.
 * Mantém os mesmos valores dos enums do banco (alert_level, risk_grade).
 */

export const ALERT_LEVELS = ["normal", "atencao", "alerta", "alerta_maximo"] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export const RISK_GRADES = ["baixo", "medio", "alto", "muito_alto"] as const;
export type RiskGrade = (typeof RISK_GRADES)[number];

/** Cor nunca vem sozinha: forma + palavra + cor (daltonismo e impressão P&B). */
export const LEVEL_META: Record<AlertLevel, { label: string; shape: string; cssVar: string }> = {
  normal: { label: "Normal", shape: "●", cssVar: "--sr-level-normal" },
  atencao: { label: "Atenção", shape: "▲", cssVar: "--sr-level-atencao" },
  alerta: { label: "Alerta", shape: "◆", cssVar: "--sr-level-alerta" },
  alerta_maximo: { label: "Alerta máximo", shape: "■", cssVar: "--sr-level-maximo" },
};

export const GRADE_LABEL: Record<RiskGrade, string> = {
  baixo: "Baixo",
  medio: "Médio",
  alto: "Alto",
  muito_alto: "Muito alto",
};

export const compareLevels = (a: AlertLevel, b: AlertLevel) =>
  ALERT_LEVELS.indexOf(a) - ALERT_LEVELS.indexOf(b);

export const maxLevel = (levels: AlertLevel[]): AlertLevel =>
  levels.reduce<AlertLevel>((acc, l) => (compareLevels(l, acc) > 0 ? l : acc), "normal");

/** "há 6 min", "há 2 h", "há 3 dias": usado no selo de frescor de todo número exibido. */
export function freshnessLabel(ts: Date, now: Date = new Date()): string {
  const min = Math.max(0, Math.round((now.getTime() - ts.getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

/** Faixa de frescor de acordo com o intervalo esperado da fonte. */
export function freshnessState(ts: Date, intervalSeconds: number, now: Date = new Date()) {
  const age = (now.getTime() - ts.getTime()) / 1000;
  if (age <= intervalSeconds * 2) return "fresh" as const;
  if (age <= intervalSeconds * 6) return "stale" as const;
  return "dead" as const;
}
