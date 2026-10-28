"use client";

import { useState } from "react";
import { Modal } from "@/components/modal";

/** Copia o endereço da página para mandar por WhatsApp ou e-mail. */
export function CopyLink() {
  const [done, setDone] = useState(false);
  // Sem acesso à área de transferência (navegador antigo, http): mostra o link para copiar à mão
  const [manual, setManual] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="sr-button sr-button-ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(window.location.href);
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          } catch {
            setManual(window.location.href);
          }
        }}
      >
        {done ? "Link copiado" : "Copiar link"}
      </button>
      <Modal
        aberto={manual != null}
        aoFechar={() => setManual(null)}
        titulo="Copie o link"
        acoes={
          <button type="button" className="sr-button" onClick={() => setManual(null)}>
            Fechar
          </button>
        }
      >
        <p>O navegador não deixou copiar sozinho. Selecione o endereço abaixo e copie.</p>
        <input
          className="sr-modal-copy"
          readOnly
          value={manual ?? ""}
          aria-label="Link desta página"
          onFocus={(e) => e.currentTarget.select()}
          autoFocus
        />
      </Modal>
    </>
  );
}
