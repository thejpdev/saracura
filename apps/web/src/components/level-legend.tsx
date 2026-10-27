import { ALERT_LEVELS, LEVEL_HINT, LEVEL_META } from "@saracura/core";
import Link from "next/link";
import { LevelBadge } from "@/components/level-badge";

/** Legenda dos níveis com o que cada um quer dizer. */
export function LevelLegend() {
  return (
    <details className="sr-legend">
      <summary>
        <span className="sr-legend-row">
          {ALERT_LEVELS.map((l) => (
            <span key={l} className="sr-legend-item">
              <span className={`sr-legend-dot sr-level-${l}`} aria-hidden="true" /> {LEVEL_META[l].label}
            </span>
          ))}
        </span>
        <span className="sr-small">O que significa cada nível?</span>
      </summary>
      <dl>
        {ALERT_LEVELS.map((l) => (
          <div key={l}>
            <dt>
              <LevelBadge level={l} />
            </dt>
            <dd>{LEVEL_HINT[l]}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-small sr-muted">
        O nível vale o maior entre o aviso oficial e a chuva medida perto dos setores. <Link href="/metodologia">Veja os limiares</Link>.
      </p>
    </details>
  );
}
