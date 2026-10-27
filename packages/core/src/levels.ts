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

/**
 * Limiares de referência de chuva (mm) usados no painel público. Mesmos valores da função SQL rain_level
 * (migration 11). Cada cliente terá os próprios limiares por setor; estes servem para todo o país.
 */
export const RAIN_THRESHOLDS: Record<Exclude<AlertLevel, "normal">, { h1: number; h24: number; h72: number }> = {
  atencao: { h1: 20, h24: 40, h72: 80 },
  alerta: { h1: 40, h24: 80, h72: 120 },
  alerta_maximo: { h1: 60, h24: 120, h72: 180 },
};

/** O que cada nível pede de quem lê, em uma frase. */
export const LEVEL_HINT: Record<AlertLevel, string> = {
  normal: "Sem aviso oficial e sem chuva forte medida perto das áreas de risco.",
  atencao: "Chuva acumulada ou aviso pedem acompanhamento das áreas de risco.",
  alerta: "Chuva forte ou aviso de perigo: áreas de risco podem ter deslizamento ou alagamento.",
  alerta_maximo: "Chuva extrema ou aviso de grande perigo: situação crítica nas áreas de risco.",
};

export function rainLevel(h1: number | null, h24: number | null, h72: number | null): AlertLevel {
  for (const level of ["alerta_maximo", "alerta", "atencao"] as const) {
    const t = RAIN_THRESHOLDS[level];
    if ((h1 ?? 0) >= t.h1 || (h24 ?? 0) >= t.h24 || (h72 ?? 0) >= t.h72) return level;
  }
  return "normal";
}
