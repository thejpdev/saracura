import type { PlaceKind } from "@/lib/types";

const PATHS: Record<string, string> = {
  // casa (abrigo)
  abrigo: "M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20",
  // cruz (saúde)
  saude: "M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z",
  // livro aberto (escola)
  escola: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13",
  // prédio com chaminé (ativo de empresa)
  ativo_empresa: "M3.5 20V10l5 3V10l5 3V5.5h4V20zM3.5 20h17M8 17h1.5M12.5 17H14",
  // pino (outro)
  outro: "M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z",
};

/** Ícone do tipo de local, para as listas (o texto do tipo vai sempre junto). */
export function KindIcon({ tipo }: { tipo: PlaceKind }) {
  return (
    <span className="sr-kind-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path d={PATHS[tipo] ?? PATHS.outro} />
      </svg>
    </span>
  );
}
