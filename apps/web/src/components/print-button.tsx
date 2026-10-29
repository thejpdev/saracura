"use client";

/** Abre a janela de impressão do navegador, onde dá para escolher "Salvar como PDF". */
export function PrintButton({ children = "Imprimir ou salvar em PDF" }: { children?: React.ReactNode }) {
  return (
    <button type="button" className="sr-button" onClick={() => window.print()}>
      {children}
    </button>
  );
}
