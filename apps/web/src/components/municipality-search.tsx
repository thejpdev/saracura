"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { MunicipalityHit } from "@/lib/types";

type Props = {
  /** Para onde a escolha leva: página pública do município ou mapa da sala de situação. */
  destino?: "pagina" | "sala";
  tamanho?: "grande" | "normal";
  placeholder?: string;
  label?: string;
};

/**
 * Busca de município com sugestões enquanto digita. Sem JavaScript, o formulário cai na página /busca.
 * Teclado: setas escolhem, Enter abre, Esc fecha.
 */
export function MunicipalitySearch({
  destino = "pagina",
  tamanho = "normal",
  placeholder = "Digite o nome do município",
  label = "Buscar município",
}: Props) {
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<MunicipalityHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/municipios?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        setHits(res.ok ? await res.json() : []);
        setActive(0);
        setOpen(true);
      } catch {
        /* digitação seguinte cancelou a anterior */
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (h: MunicipalityHit) => {
    setOpen(false);
    setQ(`${h.nome} (${h.uf})`);
    router.push(destino === "sala" ? `/sala?m=${h.slug}` : `/${h.slug}`);
  };

  const visible = open && q.trim().length >= 2;

  return (
    <div className={`sr-search sr-search-${tamanho}`} ref={box}>
      <form
        role="search"
        action="/busca"
        onSubmit={(e) => {
          if (hits[active]) {
            e.preventDefault();
            go(hits[active]);
          }
        }}
      >
        <label htmlFor={id} className="sr-visually-hidden">
          {label}
        </label>
        <svg className="sr-search-icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          id={id}
          name="q"
          type="search"
          autoComplete="off"
          placeholder={placeholder}
          value={q}
          role="combobox"
          aria-expanded={visible}
          aria-controls={`${id}-lista`}
          aria-activedescendant={visible && hits[active] ? `${id}-${active}` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value.trim().length < 2) setHits([]);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        <button type="submit" className="sr-button">
          {destino === "sala" ? "Abrir mapa" : "Buscar"}
        </button>
      </form>
      {visible && (
        <ul id={`${id}-lista`} role="listbox" className="sr-search-list">
          {hits.length === 0 ? (
            <li className="sr-search-empty">{loading ? "Buscando…" : "Nenhum município com esse nome."}</li>
          ) : (
            hits.map((h, i) => (
              <li
                key={h.ibge}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(h);
                }}
              >
                <span>
                  {h.nome} <span className="sr-muted">{h.uf}</span>
                </span>
                <span className="sr-small sr-muted">{h.tem_setor ? "com áreas de risco mapeadas" : "sem setor mapeado"}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
