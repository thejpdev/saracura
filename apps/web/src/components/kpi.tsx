/** Número em destaque com rótulo e nota curta (de onde vem ou com o que comparar). */
export function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="sr-kpi">
      <span className="sr-kpi-label">{label}</span>
      <span className="sr-kpi-value">{value}</span>
      {note && <span className="sr-kpi-note">{note}</span>}
    </div>
  );
}
