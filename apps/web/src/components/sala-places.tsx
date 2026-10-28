"use client";

import { useExplorer } from "@/components/area-explorer";
import { KindIcon } from "@/components/kind-icon";
import { LevelBadge } from "@/components/level-badge";
import { TIPO_LOCAL, ondeEsta } from "@/components/place-list";
import type { ReactNode } from "react";
import { num } from "@/lib/format";
import type { OrgPlaces, PlaceAtRisk } from "@/lib/types";

type Proprio = OrgPlaces["proprios"][number];

const PIN = "M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z";

/**
 * Locais da equipe na sala de situação: cada cartão leva o mapa ao lado até o local (pino) e destaca o setor
 * em que ele está. Fora da sala (sem mapa), vira uma lista simples.
 */
export function TeamPlaces({ locais }: { locais: Proprio[] }) {
  const ex = useExplorer();
  return (
    <ul className="sr-pcards">
      {locais.map((p) => {
        const ativo = ex?.placeFocusId === p.id;
        const corpo = (
          <>
            <KindIcon tipo={p.tipo} />
            <span className="sr-pcard-main">
              <span className="sr-pcard-title">{p.nome}</span>
              <span className="sr-pcard-sub">
                {[p.subtipo ?? TIPO_LOCAL[p.tipo], p.capacidade != null && `${num(p.capacidade)} pessoas`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {p.endereco && <span className="sr-pcard-sub">{p.endereco}</span>}
              <span className="sr-pcard-where">
                {p.setor && <LevelBadge level={p.setor.nivel} />}
                <span>{ondeEsta(p)}</span>
              </span>
            </span>
            {ex && (
              <span className="sr-pcard-go" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                  <path d={PIN} />
                </svg>
              </span>
            )}
          </>
        );
        return (
          <li key={p.id} className={`sr-pcard is-${p.setor?.nivel ?? "fora"}`} data-active={ativo || undefined}>
            {ex ? (
              <button
                type="button"
                onClick={() => ex.focusPlace(p.id, p.setor?.id)}
                aria-pressed={ativo}
                title="Ver no mapa"
              >
                {corpo}
              </button>
            ) : (
              <div>{corpo}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Escolas e unidades de saúde em setores com nível elevado: o cartão enquadra o setor no mapa da sala. */
export function PublicPlacesAtRisk({ locais, max = 8 }: { locais: PlaceAtRisk[]; max?: number }) {
  const ex = useExplorer();
  return (
    <>
      <ul className="sr-pcards">
        {locais.slice(0, max).map((p) => {
          const corpo = (
            <>
              <KindIcon tipo={p.tipo} />
              <span className="sr-pcard-main">
                <span className="sr-pcard-title">{p.nome}</span>
                <span className="sr-pcard-sub">
                  {p.tipo === "saude" ? (p.subtipo ?? "Unidade de saúde") : TIPO_LOCAL[p.tipo]}
                </span>
                <span className="sr-pcard-where">
                  <LevelBadge level={p.nivel} />
                  <span>{p.dentro ? "Dentro do setor" : "Na borda do setor"}</span>
                </span>
              </span>
            </>
          );
          return (
            <li key={p.id} className={`sr-pcard is-${p.nivel}`}>
              {ex ? (
                <button type="button" onClick={() => ex.focusArea(p.area_id)} title="Ver o setor no mapa">
                  {corpo}
                </button>
              ) : (
                <div>{corpo}</div>
              )}
            </li>
          );
        })}
      </ul>
      {locais.length > max && <p className="sr-small sr-muted">E mais {locais.length - max} locais.</p>}
    </>
  );
}

/** Cartão que leva o mapa da sala até um ponto (estação de rio); fora da sala, só o conteúdo. */
export function MapFocusCard({ id, children }: { id: string; children: ReactNode }) {
  const ex = useExplorer();
  if (!ex) return <div className="sr-pcard-plain">{children}</div>;
  const ativo = ex.placeFocusId === id;
  return (
    <div className="sr-pcard sr-pcard-rio" data-active={ativo || undefined}>
      <button type="button" onClick={() => ex.focusPlace(id)} aria-pressed={ativo} title="Ver a estação no mapa">
        <span className="sr-pcard-main">{children}</span>
        <span className="sr-pcard-go" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d={PIN} />
          </svg>
        </span>
      </button>
    </div>
  );
}
