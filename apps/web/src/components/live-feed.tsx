"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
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
 * página. Itens que chegam depois ganham o selo "novo".
 */
export function LiveFeed({ initial, limit = 8, uf = null }: { initial: PublicEvent[]; limit?: number; uf?: string | null }) {
  const [events, setEvents] = useState(initial);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const known = useRef(new Set(initial.map((e) => e.id)));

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

  if (events.length === 0) {
    return (
      <p className="sr-muted sr-small">
        Nada importante mudou nas últimas 48 h. Aqui aparece quando um município entra em alerta, sai um aviso de perigo do
        INMET ou cai chuva forte numa estação.
      </p>
    );
  }

  return (
    <ol className="sr-feed" aria-live="polite">
      {events.map((e) => (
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
  );
}

function EventLink({ e }: { e: PublicEvent }) {
  if (e.slug) return <Link href={`/${e.slug}`}>{e.titulo}</Link>;
  if (e.uf) return <Link href={`/estado/${e.uf.toLowerCase()}`}>{e.titulo}</Link>;
  return <>{e.titulo}</>;
}
