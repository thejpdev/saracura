"use client";

import { useEffect, useState } from "react";
import type { KitGrupo } from "@/lib/kit";

/**
 * Lista do kit com caixinhas. O que a pessoa marca fica só no navegador dela (localStorage): nada vai para o
 * servidor e a página continua a mesma, em cache, para todo mundo.
 */
export function KitChecklist({ chave, grupos }: { chave: string; grupos: KitGrupo[] }) {
  const storageKey = `sr-kit:${chave}`;
  const [feitos, setFeitos] = useState<Set<string>>(new Set());
  const total = grupos.reduce((s, g) => s + g.itens.length, 0);

  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lê o que ficou salvo no navegador, depois da hidratação
      if (Array.isArray(salvo)) setFeitos(new Set(salvo.filter((x) => typeof x === "string")));
    } catch {}
  }, [storageKey]);

  const trocar = (id: string) =>
    setFeitos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      try {
        localStorage.setItem(storageKey, JSON.stringify([...novo]));
      } catch {}
      return novo;
    });

  const prontos = grupos.reduce((s, g) => s + g.itens.filter((i) => feitos.has(`${g.id}.${i.id}`)).length, 0);
  return (
    <div className="sr-kit-list">
      <p className="sr-kit-progress" aria-live="polite">
        <strong>
          {prontos} de {total}
        </strong>{" "}
        itens prontos
        <span className="sr-kit-bar" aria-hidden="true">
          <span style={{ width: `${Math.round((prontos / Math.max(total, 1)) * 100)}%` }} />
        </span>
      </p>
      {grupos.map((g) => (
        <fieldset key={g.id} className="sr-kit-group">
          <legend>{g.titulo}</legend>
          <ul>
            {g.itens.map((i) => {
              const id = `${g.id}.${i.id}`;
              return (
                <li key={id}>
                  <label>
                    <input type="checkbox" checked={feitos.has(id)} onChange={() => trocar(id)} />
                    <span>
                      {i.texto}
                      {i.nota && <span className="sr-muted sr-small"> ({i.nota})</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
      {prontos > 0 && (
        <button type="button" className="sr-link-button sr-small" onClick={() => {
          setFeitos(new Set());
          try {
            localStorage.removeItem(storageKey);
          } catch {}
        }}>
          Desmarcar tudo
        </button>
      )}
    </div>
  );
}
