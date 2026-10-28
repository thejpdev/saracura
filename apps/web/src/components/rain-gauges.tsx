import { RAIN_THRESHOLDS, rainLevel, type AlertLevel } from "@saracura/core";
import { mm } from "@/lib/format";

const JANELAS = [
  { key: "h1", label: "Última hora" },
  { key: "h24", label: "24 horas" },
  { key: "h72", label: "72 horas" },
] as const;
const ORDEM = ["atencao", "alerta", "alerta_maximo"] as const;
const NOME: Record<(typeof ORDEM)[number], string> = {
  atencao: "atenção",
  alerta: "alerta",
  alerta_maximo: "alerta máximo",
};

/**
 * Quanto falta para o próximo nível em cada janela de chuva. Uma barra por janela, com as marcas dos três
 * limiares de referência; a cor da barra é o nível que aquela janela já atingiu.
 */
export function RainGauges({ h1, h24, h72 }: { h1: number | null; h24: number | null; h72: number | null }) {
  const v = { h1, h24, h72 };
  return (
    <ul className="sr-gauges">
      {JANELAS.map((j) => {
        const val = v[j.key];
        const lim = ORDEM.map((l) => ({ l, t: RAIN_THRESHOLDS[l][j.key] }));
        const top = lim[2].t * 1.15;
        const nivel: AlertLevel =
          val == null
            ? "normal"
            : rainLevel(j.key === "h1" ? val : null, j.key === "h24" ? val : null, j.key === "h72" ? val : null);
        const prox = val == null ? null : lim.find((x) => val < x.t);
        return (
          <li key={j.key} className={`sr-gauge sr-gauge-${nivel}`}>
            <div className="sr-gauge-head">
              <span>{j.label}</span>
              <strong>{mm(val)}</strong>
            </div>
            <div className="sr-gauge-track" aria-hidden="true">
              <span
                className="sr-gauge-fill"
                style={{ width: `${val == null ? 0 : Math.min(100, (100 * val) / top)}%` }}
              />
              {lim.map((x) => (
                <span
                  key={x.l}
                  className={`sr-gauge-tick sr-gauge-tick-${x.l}`}
                  style={{ left: `${(100 * x.t) / top}%` }}
                />
              ))}
            </div>
            <p className="sr-gauge-note">
              {val == null
                ? "sem leitura recente"
                : prox
                  ? `faltam ${mm(Math.max(0.1, prox.t - val))} para ${NOME[prox.l]} (${prox.t} mm)`
                  : `acima do limiar de alerta máximo (${lim[2].t} mm)`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
