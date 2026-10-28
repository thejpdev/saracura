import { LEVEL_META, RAIN_THRESHOLDS, rainLevel, type AlertLevel } from "@saracura/core";
import type { CSSProperties } from "react";
import { mm } from "@/lib/format";

const JANELAS = [
  { key: "h1", label: "Última hora", em: "na última hora" },
  { key: "h24", label: "24 horas", em: "em 24 horas" },
  { key: "h72", label: "72 horas", em: "em 72 horas" },
] as const;
type Janela = (typeof JANELAS)[number]["key"];
const NIVEIS = ["atencao", "alerta", "alerta_maximo"] as const;
const ZONAS: AlertLevel[] = ["normal", ...NIVEIS];
const NOME: Record<AlertLevel, string> = {
  normal: "normal",
  atencao: "atenção",
  alerta: "alerta",
  alerta_maximo: "alerta máximo",
};

/** Nível que só esta janela de chuva atinge. */
const nivelDa = (k: Janela, v: number | null): AlertLevel =>
  v == null ? "normal" : rainLevel(k === "h1" ? v : null, k === "h24" ? v : null, k === "h72" ? v : null);

/**
 * Posição na régua: as quatro faixas (normal, atenção, alerta, alerta máximo) têm a mesma largura, para a régua
 * ser igual nas três janelas e ler como "em que faixa estou". Dentro de cada faixa, proporcional aos milímetros.
 */
function posicao(k: Janela, v: number): number {
  const lim = [0, ...NIVEIS.map((l) => RAIN_THRESHOLDS[l][k])];
  const ultimo = lim[3] * 1.5; // a faixa de alerta máximo vai até 1,5× o limiar (a régua para aí)
  const bordas = [...lim, ultimo];
  for (let i = 0; i < 4; i++) {
    if (v < bordas[i + 1]) return 25 * i + (25 * (v - bordas[i])) / (bordas[i + 1] - bordas[i]);
  }
  return 100;
}

/**
 * Quanto falta para o setor mudar de nível pela chuva. Primeiro, uma frase com o nível de agora e a janela que
 * o define (ou a mais perto de subir); depois, uma régua por janela, com as mesmas quatro faixas e um marcador
 * na chuva medida.
 */
export function RainGauges({ h1, h24, h72 }: { h1: number | null; h24: number | null; h72: number | null }) {
  const v: Record<Janela, number | null> = { h1, h24, h72 };
  const linhas = JANELAS.map((j) => {
    const val = v[j.key];
    const nivel = nivelDa(j.key, val);
    const prox = val == null ? null : (NIVEIS.find((l) => val < RAIN_THRESHOLDS[l][j.key]) ?? null);
    const falta = val == null || !prox ? null : RAIN_THRESHOLDS[prox][j.key] - val;
    return { ...j, val, nivel, prox, falta };
  });
  const geral = rainLevel(h1, h24, h72);
  const define = geral === "normal" ? null : linhas.find((l) => l.nivel === geral);
  // Próximo nível do setor e a janela mais perto de chegar nele
  const proximo = NIVEIS[NIVEIS.indexOf(geral as (typeof NIVEIS)[number]) + 1] ?? null;
  const caminho = proximo
    ? linhas
        .filter((l) => l.val != null)
        .map((l) => ({ l, falta: RAIN_THRESHOLDS[proximo][l.key] - l.val!, perto: l.val! / RAIN_THRESHOLDS[proximo][l.key] }))
        .toSorted((a, b) => b.perto - a.perto)[0]
    : null;
  const semDado = linhas.every((l) => l.val == null);

  return (
    <div className="sr-ruler">
      {!semDado && (
        <p className={`sr-ruler-now is-${geral}`}>
          <span className="sr-ruler-now-shape" aria-hidden="true">
            {LEVEL_META[geral].shape}
          </span>
          <span>
            {define ? (
              <>
                Pela chuva medida, o setor está em <strong>{LEVEL_META[geral].label}</strong>: choveu {mm(define.val)}{" "}
                {define.em}, e o limite é {RAIN_THRESHOLDS[geral as (typeof NIVEIS)[number]][define.key]} mm.
              </>
            ) : (
              <>
                Pela chuva medida, o setor está em <strong>nível normal</strong>.
              </>
            )}{" "}
            {caminho && proximo && (
              <>
                Para chegar a {NOME[proximo]}, faltam <strong>{mm(Math.max(0.1, caminho.falta))}</strong> de chuva{" "}
                {caminho.l.em}.
              </>
            )}
          </span>
        </p>
      )}

      <div className="sr-ruler-zones" aria-hidden="true">
        {ZONAS.map((z) => (
          <span key={z} className={`is-${z}`}>
            {z === "alerta_maximo" ? "Máximo" : LEVEL_META[z].label}
          </span>
        ))}
      </div>

      <ul className="sr-ruler-list">
        {linhas.map((l) => (
          <li key={l.key} className={l === define ? "is-define" : undefined}>
            <div className="sr-ruler-head">
              <span className="sr-ruler-label">
                {l.label}
                {l === define && <span className="sr-ruler-tag">define o nível</span>}
              </span>
              <strong className="sr-ruler-val">{l.val == null ? "—" : mm(l.val)}</strong>
            </div>
            <div className="sr-ruler-track" aria-hidden="true">
              {ZONAS.map((z, i) => {
                const atual = l.val != null && z === l.nivel;
                const dentro = atual ? Math.min(100, (posicao(l.key, l.val!) - 25 * i) * 4) : 0;
                return (
                  <span
                    key={z}
                    className={`sr-ruler-zone is-${z}`}
                    data-on={(l.val != null && i < ZONAS.indexOf(l.nivel)) || undefined}
                    data-now={atual || undefined}
                    style={atual ? ({ "--sr-p": `${dentro}%` } as CSSProperties) : undefined}
                  />
                );
              })}
              {l.val != null && (
                <span className={`sr-ruler-mark is-${l.nivel}`} style={{ left: `${posicao(l.key, l.val)}%` }} />
              )}
            </div>
            <div className="sr-ruler-ticks" aria-hidden="true">
              {NIVEIS.map((n) => (
                <span key={n}>{RAIN_THRESHOLDS[n][l.key]}</span>
              ))}
            </div>
            <p className="sr-ruler-note">
              {l.val == null
                ? "Sem leitura recente."
                : l.prox
                  ? `Faltam ${mm(Math.max(0.1, l.falta!))} para ${NOME[l.prox]} (${RAIN_THRESHOLDS[l.prox][l.key]} mm).`
                  : `Passou do limite de alerta máximo (${RAIN_THRESHOLDS.alerta_maximo[l.key]} mm).`}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
