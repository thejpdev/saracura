import { LEVEL_META, type AlertLevel } from "@saracura/core";

/** Nível de risco: forma + palavra + cor, nunca só cor. */
export function LevelBadge({ level }: { level: AlertLevel }) {
  const meta = LEVEL_META[level];
  return (
    <span className={`sr-badge sr-level-${level}`}>
      <span aria-hidden="true">{meta.shape}</span> {meta.label}
    </span>
  );
}
