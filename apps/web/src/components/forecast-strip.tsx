import { WeatherIcon } from "@/components/weather-icon";
import { dateTime } from "@/lib/format";
import type { Forecast, ForecastPeriod } from "@/lib/types";

const TZ = "America/Sao_Paulo";
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const weekday = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});
const PERIODO = { manha: "manhã", tarde: "tarde", noite: "noite", dia: "" } as const;
// hora (de Brasília) em que cada período termina, para tirar da lista o que já passou hoje
const FIM = { manha: 12, tarde: 18, noite: 24, dia: 24 } as const;
export const CHUVA = {
  sem: "Sem chuva",
  possivel: "Pode chover",
  chuva: "Chuva",
  forte: "Chuva forte",
} as const;

function diaLabel(dia: string, hoje: string): string {
  const amanha = isoDay.format(new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000));
  if (dia === hoje) return "Hoje";
  if (dia === amanha) return "Amanhã";
  return weekday.format(new Date(`${dia}T12:00:00Z`)).replace(".", "");
}

/** Períodos que ainda não passaram, a partir de agora. */
export function proximosPeriodos(f: Forecast | null, agora = new Date()): (ForecastPeriod & { titulo: string })[] {
  if (!f) return [];
  const hoje = isoDay.format(agora);
  const hora = Number(hourFmt.format(agora));
  return f.periodos
    .filter((p) => p.dia > hoje || (p.dia === hoje && hora < FIM[p.periodo]))
    .map((p) => ({ ...p, titulo: [diaLabel(p.dia, hoje), PERIODO[p.periodo]].filter(Boolean).join(" · ") }));
}

const QUANDO = { manha: "de manhã", tarde: "à tarde", noite: "à noite", dia: "" } as const;
const FRASE = { possivel: "Possibilidade de chuva", chuva: "Chuva prevista", forte: "Chuva forte prevista" } as const;

/** Frase curta para o "Agora" da sala: o período mais próximo com a chuva mais forte prevista. */
export function resumoPrevisao(f: Forecast | null, agora = new Date()): string | null {
  const ps = proximosPeriodos(f, agora);
  if (ps.length === 0) return null;
  const p =
    ps.find((x) => x.chuva === "forte") ??
    ps.find((x) => x.chuva === "chuva") ??
    ps.find((x) => x.chuva === "possivel");
  if (!p || p.chuva === "sem") return "Sem chuva prevista nos próximos dias.";
  const dia = diaLabel(p.dia, isoDay.format(agora));
  const quando = dia === "Hoje" || dia === "Amanhã" ? dia.toLowerCase() : `em ${dia}`;
  return `${FRASE[p.chuva]} ${[quando, QUANDO[p.periodo]].filter(Boolean).join(" ")}.`;
}

/**
 * Previsão do INMET por período, em cartõezinhos. O INMET não informa quantos mm: o destaque vem do texto
 * da previsão (sem chuva, pode chover, chuva, chuva forte).
 */
export function ForecastStrip({ forecast, max = 9 }: { forecast: Forecast | null; max?: number }) {
  const ps = proximosPeriodos(forecast).slice(0, max);
  if (!forecast || ps.length === 0) return null;
  return (
    <>
      <ol className="sr-forecast">
        {ps.map((p) => (
          <li key={`${p.dia}-${p.periodo}`} className={`sr-forecast-item is-${p.chuva}`}>
            <span className="sr-forecast-top">
              <span className="sr-forecast-when">{p.titulo}</span>
              <WeatherIcon p={p} />
            </span>
            <span className="sr-forecast-rain">{CHUVA[p.chuva]}</span>
            <span className="sr-small">{p.resumo}</span>
            {p.temp_min != null && p.temp_max != null && (
              <span className="sr-small sr-muted">
                {p.temp_min}° a {p.temp_max}°
              </span>
            )}
          </li>
        ))}
      </ol>
      <p className="sr-small sr-muted">
        Previsão do INMET, atualizada {dateTime(forecast.coletado_em)}. O INMET não informa a quantidade de chuva
        prevista (mm), só o tipo de tempo.
      </p>
    </>
  );
}
