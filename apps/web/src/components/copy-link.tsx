"use client";

import { useState } from "react";

/** Copia o endereço da página para mandar por WhatsApp ou e-mail. */
export function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="sr-button sr-button-ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt("Copie o link:", window.location.href);
        }
      }}
    >
      {done ? "Link copiado" : "Copiar link"}
    </button>
  );
}
