/** Símbolo da marca: a saracura de perfil sobre a linha d'água. Cores pelos tokens --sr-brand-*. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path fill="var(--sr-brand-500)" d="M5 22c5 0 10 2 14 5 5-3 11-4 17-3 2-1 4-3 5-7 1-4 4-6 7-6 2 0 4 1 5 3l10 3-10 1c-1 2-2 3-4 4-1 3-2 7-4 11-4 7-12 10-20 8-7-2-11-7-14-12-2-3-4-5-6-7z" />
      <path fill="none" stroke="var(--sr-brand-500)" strokeWidth="2.6" strokeLinecap="round" d="M30 42l-3 13M36 42l4 13" />
      <path fill="none" stroke="var(--sr-brand-ink)" strokeWidth="3" strokeLinecap="round" d="M14 58h36" opacity=".6" />
    </svg>
  );
}
