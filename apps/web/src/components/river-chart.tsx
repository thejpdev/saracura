import { LevelBadge } from "@/components/level-badge";
import { Freshness } from "@/components/freshness";
import { num } from "@/lib/format";
import type { RiverStation, RiverStages } from "@/lib/types";

const TZ = "America/Sao_Paulo";
const hourFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const dayFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
const when = (t: string) => `${dayFmt.format(new Date(t))} ${hourFmt.format(new Date(t))}h`;
const COTAS = [
  { key: "atencao", label: "atenção" },
  { key: "alerta", label: "alerta" },
  { key: "alerta_maximo", label: "máximo", nome: "alerta máximo" },
] as const;

export const cm = (v: number | null | undefined) => (v == null ? "—" : `${num(v)} cm`);

/** "subiu 42 cm" / "desceu 8 cm" / "estável", para a variação em 6 ou 24 h. */
export function variacao(v: number | null): string {
  if (v == null) return "sem leitura para comparar";
  if (Math.abs(v) < 3) return "estável";
  return v > 0 ? `subiu ${num(v)} cm` : `desceu ${num(-v)} cm`;
}

/** Distância até a próxima cota acima do nível de agora, em frase curta. */
function proximaCota(nivel: number, cotas: RiverStages | null): string | null {
  if (!cotas) return null;
  const acima = COTAS.map((c) => ({ ...c, v: cotas[c.key] }))
    .filter((c): c is (typeof COTAS)[number] & { v: number } => c.v != null && c.v > nivel)
    .sort((a, b) => a.v - b.v)[0];
  return acima
    ? `faltam ${num(acima.v - nivel)} cm para a cota de ${"nome" in acima ? acima.nome : acima.label}`
    : null;
}

/**
 * Linha do nível do rio nas últimas 72 h, uma leitura por hora (a última de cada hora). SVG no servidor,
 * como o gráfico de chuva. As cotas do cliente entram como linhas de referência; a de atenção sempre aparece
 * (para mostrar a distância até ela), as outras só quando cabem perto da escala.
 */
export function RiverChart({ estacao }: { estacao: RiverStation }) {
  const pontos = estacao.pontos;
  const known = pontos.map((p) => p.cm).filter((v): v is number => v != null);
  if (known.length < 2) return <p className="sr-empty">Poucas leituras do nível nas últimas 72 horas.</p>;

  const lo0 = Math.min(...known);
  const hi0 = Math.max(...known);
  const span = Math.max(hi0 - lo0, 20);
  const cotas = COTAS.map((c) => ({ ...c, v: estacao.cotas?.[c.key] ?? null })).filter(
    (c): c is (typeof COTAS)[number] & { v: number } => c.v != null,
  );
  const visiveis = cotas.filter((c, i) => i === 0 || (c.v <= hi0 + 2 * span && c.v >= lo0 - span));
  // escala em dezenas redondas de cm, com folga acima e abaixo
  const passo = span > 200 ? 50 : 10;
  const lo = Math.floor(Math.min(lo0 - span * 0.15, ...visiveis.map((c) => c.v - span * 0.1)) / passo) * passo;
  const hi = Math.ceil(Math.max(hi0 + span * 0.15, ...visiveis.map((c) => c.v + span * 0.1)) / passo) * passo;
  const ultimo = pontos.findLastIndex((p) => p.cm != null);
  const W = 1000;
  const H = 100;
  const n = pontos.length;
  const slot = W / n;
  const x = (i: number) => (i + 0.5) * slot;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;

  // linha com quebra onde falta leitura
  let d = "";
  let aberto = false;
  pontos.forEach((p, i) => {
    if (p.cm == null) {
      aberto = false;
      return;
    }
    d += `${aberto ? "L" : "M"}${x(i).toFixed(1)},${y(p.cm).toFixed(1)}`;
    aberto = true;
  });

  const ticks: { i: number; text: string; minor?: boolean }[] = [];
  pontos.forEach((p, i) => {
    const h = Number(hourFmt.format(new Date(p.t)));
    if (h === 0) ticks.push({ i, text: dayFmt.format(new Date(p.t)) });
    else if (h === 12) ticks.push({ i, text: "12h", minor: true });
  });
  const yTicks = [hi, (hi + lo) / 2, lo].map((v) => Math.round(v));

  return (
    <figure className="sr-chart sr-river-chart">
      <div className="sr-chart-plot">
        <div className="sr-chart-y" aria-hidden="true">
          {yTicks.map((v, k) => (
            <span key={k} style={{ top: `${100 - (100 * (v - lo)) / (hi - lo)}%` }}>
              {num(v)}
            </span>
          ))}
        </div>
        <div className="sr-chart-area">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Nível do rio por hora nas últimas 72 horas na estação ${estacao.nome ?? estacao.codigo}, de ${cm(lo0)} a ${cm(hi0)}`}
          >
            {[0.5, 1].map((f) => (
              <line key={f} x1={0} x2={W} y1={H - f * H} y2={H - f * H} className="sr-chart-grid" />
            ))}
            {visiveis.map((c) => (
              <line
                key={c.key}
                x1={0}
                x2={W}
                y1={y(c.v)}
                y2={y(c.v)}
                className={`sr-chart-ref sr-chart-ref-${c.key}`}
              />
            ))}
            <path d={d} className="sr-river-line" />
            {pontos.map((p, i) => (
              <g key={p.t} className="sr-chart-bar">
                <rect x={i * slot} y={0} width={slot} height={H} className="sr-chart-hit">
                  <title>{`${when(p.t)}: ${p.cm == null ? "sem leitura" : cm(p.cm)}`}</title>
                </rect>
              </g>
            ))}
            <line x1={0} x2={W} y1={H} y2={H} className="sr-chart-base" />
          </svg>
          {visiveis.map((c) => (
            <span
              key={c.key}
              className="sr-chart-reflabel"
              style={{ top: `${100 - (100 * (c.v - lo)) / (hi - lo)}%` }}
              aria-hidden="true"
            >
              {c.label} {num(c.v)} cm
            </span>
          ))}
          <span
            className="sr-river-dot"
            style={{ left: `${(100 * x(ultimo)) / W}%`, top: `${(100 * y(pontos[ultimo].cm!)) / H}%` }}
            aria-hidden="true"
          />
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
                <th scope="col">Hora</th>
                <th scope="col" className="sr-num">
                  Nível
                </th>
              </tr>
            </thead>
            <tbody>
              {[...pontos].reverse().map((p) => (
                <tr key={p.t}>
                  <td>{when(p.t)}</td>
                  <td className="sr-num">{p.cm == null ? <span className="sr-muted">sem leitura</span> : cm(p.cm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Cabeçalho de uma estação: nível de agora, variação em 6 e 24 h e, com cotas, o nível e a distância. */
export function RiverHeadline({ estacao, compacto = false }: { estacao: RiverStation; compacto?: boolean }) {
  const falta = proximaCota(estacao.nivel_cm, estacao.cotas);
  const subindo = (estacao.var_6h ?? 0) >= 3;
  return (
    <div className={compacto ? "sr-river-head is-compact" : "sr-river-head"}>
      {compacto ? (
        <p className="sr-river-name">{estacao.nome ?? estacao.codigo}</p>
      ) : (
        <h3 className="sr-river-name">{estacao.nome ?? estacao.codigo}</h3>
      )}
      <div className="sr-river-now">
        <span className="sr-river-value">{cm(estacao.nivel_cm)}</span>
        {estacao.nivel && <LevelBadge level={estacao.nivel} />}
      </div>
      <p className="sr-small">
        <span className={subindo ? "sr-river-up" : undefined}>
          {subindo ? "▲ " : ""}
          Em 6 h {variacao(estacao.var_6h)}
        </span>
        {" · "}em 24 h {variacao(estacao.var_24h)}
        {falta && <> · {falta}</>}
      </p>
      <p className="sr-small sr-muted">
        Régua da estação {estacao.provedor.toUpperCase()} {estacao.codigo} · medido <Freshness ts={estacao.medido_em} />
      </p>
    </div>
  );
}
