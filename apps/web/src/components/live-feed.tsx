"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import type { AlertLevel } from "@saracura/core";
import type { PublicEvent } from "@/lib/types";

const REFRESH_MS = 60_000;

const TIPO_LABEL: Record<PublicEvent["tipo"], string> = {
  nivel_subiu: "Subiu de nível",
  nivel_subiu_grupo: "Subiu de nível",
  nivel_normalizou: "Voltou ao normal",
  aviso_novo: "Aviso novo",
  chuva_extrema: "Chuva forte",
};

/**
 * "Acontecendo agora": começa com o que veio do servidor e busca de novo a cada minuto, sem recarregar a
 * página. Itens que chegam depois ganham o selo "novo". Com `fit`, mostra só os itens que cabem na altura do
 * cartão (sem barra de rolagem) e um link para o resto. Com `filtros` (página /agora), filtra por nível e mostra
 * `pagina` itens por vez, com o botão "Mostrar mais".
 */
const NIVEIS: { id: AlertLevel | "todos"; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "alerta_maximo", label: "Alerta máximo" },
  { id: "alerta", label: "Alerta" },
  { id: "atencao", label: "Atenção" },
  { id: "normal", label: "Normal" },
];
export function LiveFeed({
  initial,
  limit = 8,
  uf = null,
  fit = false,
  filtros = false,
  pagina = 20,
}: {
  initial: PublicEvent[];
  limit?: number;
  uf?: string | null;
  fit?: boolean;
  filtros?: boolean;
  pagina?: number;
}) {
  const [nivel, setNivel] = useState<AlertLevel | "todos">("todos");
  const [mostrar, setMostrar] = useState(pagina);
  const [events, setEvents] = useState(initial);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [hidden, setHidden] = useState(0);
  const known = useRef(new Set(initial.map((e) => e.id)));
  const list = useRef<HTMLOListElement>(null);

  // Esconde os itens que passam da altura do cartão; refaz quando o cartão muda de tamanho ou chega evento.
  useLayoutEffect(() => {
    const ol = list.current;
    if (!fit || !ol) return;
    const medir = () => {
      const items = [...ol.children] as HTMLElement[];
      for (const li of items) li.hidden = false;
      const fim = ol.getBoundingClientRect().bottom;
      let n = 0;
      for (const [i, li] of items.entries()) {
        // o primeiro aparece sempre, mesmo se o cartão for baixo
        // depois do primeiro que não cabe, os seguintes saem todos (a lista não pula itens)
        if (n > 0 || (i > 0 && li.getBoundingClientRect().bottom > fim + 1)) {
          li.hidden = true;
          n++;
        }
      }
      setHidden(n);
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(ol);
    return () => ro.disconnect();
  }, [fit, events]);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const qs = new URLSearchParams({ limite: String(limit), ...(uf ? { uf } : {}) });
        const res = await fetch(`/api/eventos?${qs}`, { cache: "no-store" });
        if (!res.ok || !alive) return;
        const next = (await res.json()) as PublicEvent[];
        const novos = next.filter((e) => !known.current.has(e.id)).map((e) => e.id);
        for (const id of novos) known.current.add(id);
        setEvents(next);
        if (novos.length) setFresh((cur) => new Set([...cur, ...novos]));
      } catch {
        // sem rede: tenta de novo no próximo minuto
      }
    };
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [limit, uf]);

  const filtrados = filtros && nivel !== "todos" ? events.filter((e) => e.nivel === nivel) : events;
  const visiveis = filtros ? filtrados.slice(0, mostrar) : filtrados;
  const contagem = (id: AlertLevel | "todos") => (id === "todos" ? events.length : events.filter((e) => e.nivel === id).length);

  if (events.length === 0) {
    return (
      <p className="sr-muted sr-small">
        Nada importante mudou nas últimas 48 h. Aqui aparece quando um município entra em alerta, sai um aviso de perigo do
        INMET ou cai chuva forte numa estação.
      </p>
    );
  }

  return (
    <>
    {filtros && (
      <div className="sr-feed-filtros" role="group" aria-label="Filtrar por nível">
        {NIVEIS.filter((n) => n.id === "todos" || contagem(n.id) > 0).map((n) => (
          <button
            key={n.id}
            type="button"
            className={`sr-feed-filtro${n.id !== "todos" ? ` is-${n.id}` : ""}`}
            aria-pressed={nivel === n.id}
            onClick={() => {
              setNivel(n.id);
              setMostrar(pagina);
            }}
          >
            {n.label} <span className="sr-feed-filtro-n">{contagem(n.id)}</span>
          </button>
        ))}
      </div>
    )}
    <ol className={`sr-feed${fit ? " is-fit" : ""}${filtros ? " is-cards" : ""}`} aria-live="polite" ref={list}>
      {visiveis.map((e) => (
        <li key={e.id} className={fresh.has(e.id) ? "is-new" : undefined}>
          <div className="sr-feed-head">
            <LevelBadge level={e.nivel} />
            <span className="sr-feed-tipo">{TIPO_LABEL[e.tipo]}</span>
            {fresh.has(e.id) && <span className="sr-feed-novo">novo</span>}
            <Freshness ts={e.em} />
          </div>
          <p className="sr-feed-title">
            <EventLink e={e} />
          </p>
          {e.resumo && <p className="sr-feed-resumo">{e.resumo}</p>}
          {e.tipo === "nivel_subiu_grupo" && Array.isArray(e.detalhe.municipios) && (
            <p className="sr-feed-resumo">
              {e.detalhe.municipios.slice(0, 4).map((m, i) => (
                <span key={m.slug}>
                  {i > 0 && ", "}
                  <Link href={`/${m.slug}`}>{m.nome}</Link>
                </span>
              ))}
              {e.detalhe.municipios.length > 4 && ` e mais ${e.detalhe.municipios.length - 4}`}
            </p>
          )}
        </li>
      ))}
    </ol>
    {filtros && filtrados.length === 0 && <p className="sr-muted sr-small">Nenhum evento neste nível nas últimas 48 h.</p>}
    {filtros && filtrados.length > visiveis.length && (
      <button type="button" className="sr-feed-more sr-feed-mais" onClick={() => setMostrar((n) => n + pagina)}>
        Mostrar mais {Math.min(pagina, filtrados.length - visiveis.length)} de {filtrados.length - visiveis.length}
      </button>
    )}
    {fit && hidden > 0 && (
      <Link href="/agora" className="sr-feed-more">
        Mais {hidden} {hidden === 1 ? "evento" : "eventos"} · Ver tudo
      </Link>
    )}
    </>
  );
}

function EventLink({ e }: { e: PublicEvent }) {
  if (e.slug) return <Link href={`/${e.slug}`}>{e.titulo}</Link>;
  if (e.uf) return <Link href={`/estado/${e.uf.toLowerCase()}`}>{e.titulo}</Link>;
  return <>{e.titulo}</>;
}
