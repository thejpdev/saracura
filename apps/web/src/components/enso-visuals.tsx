import { FASE_LABEL, IMPACTO_LABEL, IMPACTO_UF, type Impacto, type Situacao } from "@/lib/enso";
import { UF_NOME } from "@/lib/uf";

const MIN = -2.5;
const MAX = 2.5;
const fmt = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`;
export const anomaliaTexto = fmt;

/** Ponto no semicírculo (raio r, centro 100,100) para um valor do índice. */
function ponto(v: number, r: number): [number, number] {
  const t = (Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN); // 0 a 1
  const ang = Math.PI * (1 - t);
  return [100 + r * Math.cos(ang), 100 - r * Math.sin(ang)];
}
function arco(de: number, ate: number, r: number): string {
  const [x1, y1] = ponto(de, r);
  const [x2, y2] = ponto(ate, r);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** Medidor do ONI: faixas de La Niña, neutro e El Niño (fraco a muito forte) e o ponteiro no último trimestre. */
export function EnsoGauge({ s }: { s: Situacao }) {
  const [px, py] = ponto(s.anomalia, 70);
  const faixas: [number, number, string][] = [
    [MIN, -0.5, "is-nina"],
    [-0.5, 0.5, "is-neutro"],
    [0.5, 1, "is-nino-1"],
    [1, 1.5, "is-nino-2"],
    [1.5, 2, "is-nino-3"],
    [2, MAX, "is-nino-4"],
  ];
  return (
    <figure className="sr-enso-gauge">
      <svg viewBox="0 0 200 118" role="img" aria-label={`Índice ONI em ${fmt(s.anomalia)}: ${FASE_LABEL[s.fase]}`}>
        {faixas.map(([a, b, c]) => (
          <path key={c} d={arco(a, b, 80)} className={`sr-enso-faixa ${c}`} />
        ))}
        {[-2, -1, 0, 1, 2].map((v) => {
          const [x, y] = ponto(v, 98);
          return (
            <text key={v} x={x} y={y + 3} className="sr-enso-tick" textAnchor="middle">
              {v > 0 ? `+${v}` : v}
            </text>
          );
        })}
        <line x1="100" y1="100" x2={px.toFixed(1)} y2={py.toFixed(1)} className="sr-enso-needle" />
        <circle cx="100" cy="100" r="5" className="sr-enso-hub" />
      </svg>
      <figcaption>
        <strong className="sr-enso-valor">{fmt(s.anomalia)}</strong>
        <span>
          {FASE_LABEL[s.fase]}
          {s.intensidade ? ` ${s.intensidade}` : ""}
        </span>
      </figcaption>
    </figure>
  );
}

/** Barras do índice nos últimos 12 trimestres. */
export function EnsoRecentes({ s }: { s: Situacao }) {
  const max = Math.max(1, ...s.recentes.map((r) => Math.abs(r.anomalia)));
  return (
    <ol className="sr-enso-bars" aria-label="Índice nos últimos 12 trimestres">
      {s.recentes.map((r) => (
        <li key={r.rotulo} title={`${r.rotulo}: ${fmt(r.anomalia)}`}>
          <span className="sr-enso-bar-area">
            <span
              className={`sr-enso-bar ${r.anomalia >= 0.5 ? "is-nino" : r.anomalia <= -0.5 ? "is-nina" : "is-neutro"}`}
              style={{
                height: `${(Math.abs(r.anomalia) / max) * 50}%`,
                [r.anomalia >= 0 ? "bottom" : "top"]: "50%",
              }}
            />
          </span>
          <span className="sr-enso-bar-label">{r.rotulo.split(" ")[0]}</span>
        </li>
      ))}
    </ol>
  );
}

/** Grade com uma casa por estado na posição aproximada do mapa (cartograma), colorida pelo impacto típico. */
const GRADE: (string | null)[][] = [
  [null, "RR", "AP", null, null, null],
  ["AM", "PA", "MA", "CE", "RN", null],
  ["AC", "RO", "TO", "PI", "PB", null],
  [null, "MT", "GO", "BA", "PE", null],
  [null, "MS", "DF", "MG", "SE", "AL"],
  [null, "PR", "SP", "RJ", "ES", null],
  [null, "SC", null, null, null, null],
  [null, "RS", null, null, null, null],
];

export function EnsoMapa({ destaque }: { destaque?: string }) {
  const tipos: Impacto[] = ["chuva", "seca", "calor"];
  return (
    <figure className="sr-enso-mapa">
      <div className="sr-enso-grade" role="img" aria-label="Mapa dos impactos típicos do El Niño por estado">
        {GRADE.flatMap((linha, r) =>
          linha.map((uf, c) =>
            uf ? (
              <span
                key={uf}
                className={`sr-enso-uf is-${IMPACTO_UF[uf]}${destaque === uf ? " is-destaque" : ""}`}
                style={{ gridRow: r + 1, gridColumn: c + 1 }}
                title={`${UF_NOME[uf] ?? uf}: ${IMPACTO_LABEL[IMPACTO_UF[uf]].toLowerCase()}`}
              >
                {uf}
              </span>
            ) : null,
          ),
        )}
      </div>
      <figcaption>
        <ul className="sr-enso-legenda">
          {tipos.map((t) => (
            <li key={t}>
              <span className={`sr-enso-chip is-${t}`} aria-hidden="true" /> {IMPACTO_LABEL[t]}
            </li>
          ))}
        </ul>
        <p className="sr-small sr-muted">
          Padrão mais comum em episódios de El Niño, segundo o CPTEC/INPE. Cada episódio é diferente e o efeito varia
          dentro de cada estado.
        </p>
      </figcaption>
    </figure>
  );
}
