"use client";

import { useEffect, useSyncExternalStore } from "react";

type Tipo = "ok" | "erro";
type Aviso = { id: number; tipo: Tipo; texto: string };

// Avisos na tela, fora do React, para qualquer componente poder disparar um
let avisos: Aviso[] = [];
let seq = 0;
const ouvintes = new Set<() => void>();
const mudar = (novos: Aviso[]) => {
  avisos = novos;
  ouvintes.forEach((f) => f());
};
const fechar = (id: number) => mudar(avisos.filter((a) => a.id !== id));

/** Mostra um aviso no canto da tela. Some sozinho: 4 s se deu certo, 8 s se deu erro (dá para fechar antes). */
export function toast(tipo: Tipo, texto: string) {
  const id = ++seq;
  // Mesmo texto já na tela: troca pelo novo em vez de empilhar
  mudar([...avisos.filter((a) => a.texto !== texto).slice(-2), { id, tipo, texto }]);
  setTimeout(() => fechar(id), tipo === "erro" ? 8000 : 4000);
}

// Cada resultado de server action vira um aviso só uma vez (o StrictMode roda o efeito duas vezes)
const vistos = new WeakSet<object>();

/** Mostra como aviso o retorno de uma server action ({ erro } ou { aviso }). */
export function useActionToast(state: { erro?: string; aviso?: string } | null | undefined) {
  useEffect(() => {
    if (!state || vistos.has(state)) return;
    vistos.add(state);
    if (state.erro) toast("erro", state.erro);
    else if (state.aviso) toast("ok", state.aviso);
  }, [state]);
}

/** Onde os avisos aparecem; fica no layout raiz, então sobrevive à troca de página e some no tempo certo. */
export function Toaster() {
  const lista = useSyncExternalStore(
    (cb) => {
      ouvintes.add(cb);
      return () => ouvintes.delete(cb);
    },
    () => avisos,
    () => avisos,
  );
  return (
    <div className="sr-toasts" aria-live="polite">
      {lista.map((a) => (
        <div key={a.id} className={`sr-toast is-${a.tipo}`} role={a.tipo === "erro" ? "alert" : "status"}>
          <span className="sr-toast-icon" aria-hidden="true">
            {a.tipo === "erro" ? "!" : "✓"}
          </span>
          <span className="sr-toast-text">{a.texto}</span>
          <button type="button" className="sr-toast-close" onClick={() => fechar(a.id)} aria-label="Fechar aviso">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
