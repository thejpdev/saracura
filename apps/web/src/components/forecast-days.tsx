import { RAIN_THRESHOLDS } from "@saracura/core";
import { mm, proximosPeriodos } from "@/components/forecast-strip";
import { WeatherIcon } from "@/components/weather-icon";
import { dateTime } from "@/lib/format";
import type { Forecast, ForecastPeriod } from "@/lib/types";

const ORDEM = ["sem", "possivel", "chuva", "forte"] as const;

export type Dia = {
  dia: string;
  titulo: string;
  chuva: ForecastPeriod["chuva"];
  /** período que representa o dia no ícone (o de chuva mais forte) */
  icone: ForecastPeriod;
  min: number | null;
  max: number | null;
  mm: number | null;
};

/** Agrupa os períodos que ainda não passaram por dia: o pior tipo de chuva, a soma dos mm e a faixa de temperatura. */
export function previsaoPorDia(f: Forecast | null, agora = new Date()): Dia[] {
  const dias = new Map<string, Dia>();
  for (const p of proximosPeriodos(f, agora)) {
    const titulo = p.titulo.split(" · ")[0];
    const d = dias.get(p.dia);
    if (!d) {
      dias.set(p.dia, {
        dia: p.dia,
        titulo,
        chuva: p.chuva,
        icone: p,
        min: p.temp_min,
        max: p.temp_max,
        mm: p.mm ?? null,
      });
      continue;
    }
    if (ORDEM.indexOf(p.chuva) > ORDEM.indexOf(d.chuva)) {
      d.chuva = p.chuva;
      d.icone = p;
    }
    if (p.temp_min != null) d.min = d.min == null ? p.temp_min : Math.min(d.min, p.temp_min);
    if (p.temp_max != null) d.max = d.max == null ? p.temp_max : Math.max(d.max, p.temp_max);
    if (p.mm != null) d.mm = (d.mm ?? 0) + p.mm;
  }
  return [...dias.values()];
}

/** A chuva do dia em linguagem simples. */
export function chuvaSimples(d: Pick<Dia, "chuva" | "mm">): string {
  const q = d.mm != null && d.mm >= 1 ? mm(d.mm) : null;
  switch (d.chuva) {
    case "sem":
      return q ? `Pouca chuva (${q})` : "Sem chuva";
    case "possivel":
      return q ? `Pode chover, cerca de ${q}` : "Pode chover";
    case "chuva":
      return q ? `Chuva, cerca de ${q}` : "Dia de chuva";
    case "forte":
      return q ? `Chuva forte, cerca de ${q}` : "Chuva forte";
  }
}

/**
 * Frase de risco do dia, pelos mesmos limiares de referência do nível de atenção (40 mm em 24 h). Sem mm, só a
 * chuva forte do INMET conta. Nulo quando a chuva prevista fica abaixo disso.
 */
export function riscoDoDia(d: Pick<Dia, "chuva" | "mm">, temSetores: boolean): string | null {
  const onde = temSetores ? "nas áreas de risco daqui" : "em áreas baixas e encostas";
  if (d.mm != null && d.mm >= RAIN_THRESHOLDS.alerta.h24)
    return `Chuva bem acima do que costuma causar alagamento e deslizamento ${onde}.`;
  if (d.mm != null && d.mm >= RAIN_THRESHOLDS.atencao.h24)
    return `Chuva acima do que costuma causar alagamento ${onde}.`;
  if (d.chuva === "forte") return "Chuva forte prevista: acompanhe os avisos da Defesa Civil.";
  return null;
}

/** Frase dos próximos 3 dias pelo total em 72 h (limiar de atenção: 80 mm). */
export function risco72h(f: Forecast | null): string | null {
  const t = f?.mm?.h72;
  if (t == null || t < RAIN_THRESHOLDS.atencao.h72) return null;
  return `Até ${mm(t)} nos próximos 3 dias: acima de ${RAIN_THRESHOLDS.atencao.h72} mm em 72 h o solo encharca e o risco de deslizamento sobe.`;
}

/**
 * "Hoje e próximos dias": a previsão do INMET em linguagem simples, um cartão por dia. A versão técnica (por
 * período, rodada do modelo) continua na sala de situação do painel. Sem JavaScript no navegador.
 */
export function ForecastDays({
  forecast,
  temSetores,
  max = 4,
  compacto = false,
}: {
  forecast: Forecast | null;
  temSetores: boolean;
  max?: number;
  compacto?: boolean;
}) {
  const dias = previsaoPorDia(forecast).slice(0, max);
  if (!forecast || dias.length === 0) return null;
  const tres = risco72h(forecast);
  return (
    <div className={`sr-days${compacto ? " is-compacto" : ""}`}>
      {tres && (
        <p className="sr-days-alerta" role="note">
          <span aria-hidden="true">▲ </span>
          {tres}
        </p>
      )}
      <ol className="sr-days-list">
        {dias.map((d) => {
          const risco = riscoDoDia(d, temSetores);
          return (
            <li key={d.dia} className={`sr-day is-${d.chuva}${risco ? " tem-risco" : ""}`}>
              <span className="sr-day-when">{d.titulo}</span>
              <span className="sr-day-icon">
                <WeatherIcon p={{ ...d.icone, periodo: d.icone.periodo === "noite" ? "dia" : d.icone.periodo }} />
              </span>
              {d.max != null && d.min != null && (
                <span className="sr-day-temp">
                  <strong>{d.max}°</strong> <span className="sr-muted">{d.min}°</span>
                </span>
              )}
              <span className="sr-day-rain">{chuvaSimples(d)}</span>
              {risco && (
                <span className="sr-day-risk">
                  <span aria-hidden="true">▲ </span>
                  {risco}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="sr-small sr-muted">
        Previsão do INMET{forecast.coletado_em ? `, atualizada ${dateTime(forecast.coletado_em)}` : ""}.
        {forecast.mm ? " Milímetros de chuva: modelo do ECMWF (ECMWF Open Data, CC BY 4.0), média no município." : ""}
      </p>
    </div>
  );
}
