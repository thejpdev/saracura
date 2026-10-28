import { RAIN_THRESHOLDS } from "@saracura/core";
import { ChartHits } from "@/components/chart-hits";
import { mm } from "@/lib/format";
import type { RainPoint } from "@/lib/types";

const TZ = "America/Sao_Paulo";
const hourFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const dayFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
const dayUtc = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dateTimeShort = (t: string) => `${dayFmt.format(new Date(t))} ${hourFmt.format(new Date(t))}h`;
const LEVELS = ["atencao", "alerta", "alerta_maximo"] as const;
const LEVEL_WORD = { atencao: "atenção", alerta: "alerta", alerta_maximo: "máximo" } as const;

/** Arredonda para cima num valor "redondo" de eixo: 5, 10, 20, 25, 50, 100... */
function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v) ?? 10 * p;
}

/**
 * Barras de chuva, uma por hora ou por dia. Desenho em SVG no servidor, sem JavaScript no navegador:
 * passar o mouse numa barra mostra a hora e o valor (ChartHits). As linhas de referência são os limiares
 * de 1 h (barras por hora) ou de 24 h (barras por dia) e só aparecem quando cabem na escala.
 * Marcos (opcional) são linhas verticais com um rótulo curto, ex.: abertura e encerramento de uma ocorrência.
 */
export function RainChart({
  pontos,
  resolucao,
  label,
  marcos = [],
}: {
  pontos: RainPoint[];
  resolucao: "hora" | "dia";
  label: string;
  marcos?: { t: string; label: string }[];
}) {
  const vals = pontos.map((p) => p.mm);
  const known = vals.filter((v): v is number => v != null);
  if (known.length === 0) return <p className="sr-empty">Sem leituras de chuva neste período.</p>;

  const dia = resolucao === "dia";
  const maxV = Math.max(...known);
  const yMax = niceMax(Math.max(maxV * 1.1, dia ? 10 : 5));
  const n = pontos.length;
  const W = 1000;
  const H = 100;
  const slot = W / n;
  const bw = Math.max(1, Math.min(slot - (slot > 6 ? 2 : 1), dia ? 40 : 24));
  const when = (t: string) =>
    dia ? dayUtc.format(new Date(`${t}T00:00:00Z`)) : `${dayFmt.format(new Date(t))} ${hourFmt.format(new Date(t))}h`;
  const total = known.reduce((s, v) => s + v, 0);
  const peakI = vals.indexOf(maxV);
  const refs = LEVELS.map((l) => ({ l, v: dia ? RAIN_THRESHOLDS[l].h24 : RAIN_THRESHOLDS[l].h1 })).filter(
    (r) => r.v <= yMax,
  );

  // posição dos marcos em % da largura; rótulo só quando não encosta no anterior
  const t0 = Date.parse(pontos[0].t);
  const linhas = marcos
    .map((m) => {
      const i = dia
        ? pontos.findIndex((p) => p.t === isoDay.format(new Date(m.t))) + 0.5
        : (Date.parse(m.t) - t0) / 3_600_000;
      return { ...m, x: (100 * i) / n, mostra: false };
    })
    .filter((m) => m.x >= 0 && m.x <= 100)
    .sort((a, b) => a.x - b.x)
    .reduce<{ t: string; label: string; x: number; mostra: boolean }[]>((acc, m) => {
      const anterior = acc.findLast((a) => a.mostra);
      return [...acc, { ...m, mostra: !anterior || m.x - anterior.x >= 12 }];
    }, []);

  // marcas do eixo x: meia-noite e meio-dia (por hora) ou a cada 7 dias (por dia)
  const ticks: { i: number; text: string; minor?: boolean }[] = [];
  pontos.forEach((p, i) => {
    if (dia) {
      if ((n - 1 - i) % 7 === 0) ticks.push({ i, text: dayUtc.format(new Date(`${p.t}T00:00:00Z`)) });
    } else {
      const h = Number(hourFmt.format(new Date(p.t)));
      if (h === 0) ticks.push({ i, text: dayFmt.format(new Date(p.t)) });
      else if (h === 12 && n <= 96) ticks.push({ i, text: "12h", minor: true });
    }
  });

  return (
    <figure className="sr-chart">
      <figcaption className="sr-chart-summary">
        <span>
          Total: <strong>{mm(total)}</strong>
        </span>
        {maxV > 0 ? (
          <span>
            {dia ? "Dia mais chuvoso" : "Hora mais chuvosa"}: <strong>{mm(maxV)}</strong> em {when(pontos[peakI].t)}
          </span>
        ) : (
          <span>Sem chuva no período</span>
        )}
        {known.length < n && (
          <span className="sr-muted">
            {n - known.length}{" "}
            {dia ? (n - known.length === 1 ? "dia" : "dias") : n - known.length === 1 ? "hora" : "horas"} sem leitura
          </span>
        )}
      </figcaption>
      <div className="sr-chart-plot">
        <div className="sr-chart-y" aria-hidden="true">
          {[yMax, yMax / 2, 0].map((v) => (
            <span key={v} style={{ top: `${100 - (100 * v) / yMax}%` }}>
              {v.toLocaleString("pt-BR")}
            </span>
          ))}
        </div>
        <div className="sr-chart-area">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
            {[0.5, 1].map((f) => (
              <line key={f} x1={0} x2={W} y1={H - f * H} y2={H - f * H} className="sr-chart-grid" />
            ))}
            {refs.map((r) => (
              <line
                key={r.l}
                x1={0}
                x2={W}
                y1={H - (r.v / yMax) * H}
                y2={H - (r.v / yMax) * H}
                className={`sr-chart-ref sr-chart-ref-${r.l}`}
              />
            ))}
            {pontos.map((p, i) => {
              const x = i * slot + (slot - bw) / 2;
              return (
                <g key={p.t}>
                  {p.mm == null ? (
                    <rect x={x} y={H - 1.5} width={bw} height={1.5} className="sr-chart-gap" />
                  ) : (
                    p.mm > 0 && (
                      <rect
                        x={x}
                        y={H - (p.mm / yMax) * H}
                        width={bw}
                        height={(p.mm / yMax) * H}
                        className="sr-chart-fill"
                      />
                    )
                  )}
                </g>
              );
            })}
            <line x1={0} x2={W} y1={H} y2={H} className="sr-chart-base" />
          </svg>
          <ChartHits tips={pontos.map((p) => `${when(p.t)}: ${p.mm == null ? "sem leitura" : mm(p.mm)}`)} />
          {refs.map((r) => (
            <span
              key={r.l}
              className="sr-chart-reflabel"
              style={{ top: `${100 - (100 * r.v) / yMax}%` }}
              aria-hidden="true"
            >
              {LEVEL_WORD[r.l]} {r.v} mm
            </span>
          ))}
          {linhas.map((m, k) => (
            <span
              key={k}
              className={`sr-chart-marco sr-tip${m.x > 70 ? " sr-tip-end" : ""}`}
              style={{ left: `${m.x}%` }}
              data-tip={`${m.label}: ${dateTimeShort(m.t)}`}
            >
              {m.mostra && <span className={m.x > 70 ? "sr-chart-marco-fim" : undefined}>{m.label}</span>}
            </span>
          ))}
          <div className="sr-chart-x" aria-hidden="true">
            {ticks.map((t) => (
              <span
                key={t.i}
                style={{ left: `${((t.i + 0.5) / n) * 100}%` }}
                className={
                  [t.i < n * 0.04 && "sr-chart-x-first", t.minor && "sr-chart-x-minor"].filter(Boolean).join(" ") ||
                  undefined
                }
              >
                {t.text}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="sr-chart-table">
        <summary>Ver os números</summary>
        <div className="sr-table-wrap">
          <table className="sr-table">
            <thead>
              <tr>
                <th scope="col">{dia ? "Dia" : "Hora"}</th>
                <th scope="col" className="sr-num">
                  Chuva
                </th>
              </tr>
            </thead>
            <tbody>
              {[...pontos].reverse().map((p) => (
                <tr key={p.t}>
                  <td>{when(p.t)}</td>
                  <td className="sr-num">{p.mm == null ? <span className="sr-muted">sem leitura</span> : mm(p.mm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Barrinhas de 24 h para tabelas: só o formato da chuva, sem eixos. */
export function RainSpark({ pontos, label }: { pontos: RainPoint[]; label: string }) {
  const known = pontos.map((p) => p.mm).filter((v): v is number => v != null);
  if (known.length === 0) return <span className="sr-muted sr-small sr-block">sem leitura</span>;
  const max = Math.max(5, ...known);
  const n = pontos.length;
  const W = 96;
  const H = 24;
  const slot = W / n;
  const total = known.reduce((a, v) => a + v, 0);
  const pico = pontos.find((p) => p.mm === Math.max(...known))!;
  const tip =
    total > 0
      ? `${mm(total)} em 24 h · maior hora: ${mm(pico.mm!)} às ${hourFmt.format(new Date(pico.t))}h`
      : "Sem chuva em 24 h";
  return (
    <span className="sr-spark-wrap sr-tip sr-tip-left" data-tip={tip}>
    <svg className="sr-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
      <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} className="sr-chart-base" />
      {pontos.map((p, i) =>
        p.mm ? (
          <rect
            key={p.t}
            x={i * slot + 0.5}
            y={H - (p.mm / max) * H}
            width={Math.max(1, slot - 1)}
            height={(p.mm / max) * H}
            className="sr-chart-fill"
          />
        ) : null,
      )}
    </svg>
    </span>
  );
}
