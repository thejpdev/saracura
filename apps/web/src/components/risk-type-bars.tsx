import { compact, num } from "@/lib/format";

/** Pessoas por tipo de risco, em barras horizontais (município e Brasil). */
export function RiskTypeBars({
  data,
  limit,
}: {
  data: { tipologia: string; setores: number; pessoas: number }[];
  /** Mostra só os N maiores e soma o resto em "Outros". */
  limit?: number;
}) {
  let rows = data;
  if (limit && data.length > limit) {
    const rest = data.slice(limit);
    rows = [
      ...data.slice(0, limit),
      {
        tipologia: `Outros (${rest.length} tipos)`,
        setores: rest.reduce((s, d) => s + d.setores, 0),
        pessoas: rest.reduce((s, d) => s + d.pessoas, 0),
      },
    ];
  }
  const max = Math.max(1, ...rows.map((d) => d.pessoas));
  const big = max >= 100_000;
  return (
    <ul className="sr-bars">
      {rows.map((d) => (
        <li
          key={d.tipologia}
          className="sr-tip"
          data-tip={`${d.tipologia}: ${num(d.pessoas)} ${d.pessoas === 1 ? "pessoa" : "pessoas"} em ${num(d.setores)} ${d.setores === 1 ? "setor" : "setores"}`}
        >
          <span className="sr-bar-label">
            {d.tipologia} <span className="sr-muted">· {num(d.setores)} {d.setores === 1 ? "setor" : "setores"}</span>
          </span>
          <span className="sr-bar-track" aria-hidden="true">
            <span className="sr-bar-fill" style={{ width: `${Math.max(2, (100 * d.pessoas) / max)}%` }} />
          </span>
          <span className="sr-bar-value">{big ? compact(d.pessoas) : num(d.pessoas)}</span>
        </li>
      ))}
    </ul>
  );
}
