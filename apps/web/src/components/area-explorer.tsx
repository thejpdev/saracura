"use client";

import { ALERT_LEVELS, GRADE_LABEL, LEVEL_META, compareLevels, type AlertLevel, type RiskGrade } from "@saracura/core";
import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LevelBadge } from "@/components/level-badge";
import { RiskMap, type MapPlace } from "@/components/risk-map";
import type { AreaCollection } from "@/lib/types";

type Feature = AreaCollection["features"][number];

const LIST_LIMIT = 60;

const PESSOAS = [
  { v: 0, label: "Qualquer número" },
  { v: 50, label: "50 ou mais" },
  { v: 200, label: "200 ou mais" },
  { v: 1000, label: "1.000 ou mais" },
];
const CHUVA = [
  { v: 0, label: "Qualquer chuva" },
  { v: 20, label: "20 mm ou mais" },
  { v: 50, label: "50 mm ou mais" },
  { v: 80, label: "80 mm ou mais" },
];

type Filters = { niveis: AlertLevel[]; graus: RiskGrade[]; tipologia: string; pessoas: number; chuva72: number };
const EMPTY: Filters = { niveis: [], graus: [], tipologia: "", pessoas: 0, chuva72: 0 };

/** "lista" enquadra o setor; "mapa" rola a lista até ele; "local" só destaca (o mapa vai até o local). */
type Focus = { id: string; from: "lista" | "mapa" | "local" } | null;

type Explorer = {
  /** Destaca o setor e enquadra o mapa nele. */
  focusArea: (id: string) => void;
  /** Leva o mapa até o local (pino) e destaca o setor em que ele está, sem tirar a lista do lugar. */
  focusPlace: (id: string, areaId?: string | null) => void;
  placeFocusId: string | null;
};
const ExplorerContext = createContext<Explorer | null>(null);
/** Para os blocos da lateral (aside) conversarem com o mapa; nulo fora do AreaExplorer. */
export const useExplorer = () => useContext(ExplorerContext);

/**
 * Mapa + filtros + lista de setores. É o mesmo componente na página do município e na sala de situação
 * do painel, para o mapa funcionar igual em todo lugar. Os filtros valem para o mapa e para a lista;
 * clicar num setor da lista enquadra o mapa nele, e clicar no mapa destaca o setor na lista.
 */
export function AreaExplorer({
  areas,
  aside,
  variant = "sala",
  initialFocus = null,
  places,
}: {
  areas: AreaCollection;
  aside?: ReactNode;
  /** "sala": tela cheia do painel. "pagina": cartão dentro da página do município. */
  variant?: "sala" | "pagina";
  /** Setor já destacado ao abrir (link "ver no mapa do município" da página do setor). */
  initialFocus?: string | null;
  /** Locais como pinos no mapa; os blocos da lateral levam o mapa até eles com useExplorer(). */
  places?: MapPlace[];
}) {
  const [f, setF] = useState<Filters>(EMPTY);
  const [focus, setFocus] = useState<Focus>(initialFocus ? { id: initialFocus, from: "lista" } : null);
  const [showFilters, setShowFilters] = useState(variant === "sala");
  const [placeFocus, setPlaceFocus] = useState<{ id: string; n: number } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const explorer = useMemo<Explorer>(() => {
    // No celular o mapa fica acima da lateral: volta até ele para a pessoa ver o resultado do clique.
    const showMap = () => {
      const el = rootRef.current?.querySelector<HTMLElement>(".sr-map");
      if (el && el.getBoundingClientRect().bottom < 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    return {
      focusArea: (id) => {
        setFocus({ id, from: "lista" });
        showMap();
      },
      focusPlace: (id, areaId) => {
        setPlaceFocus((cur) => ({ id, n: (cur?.n ?? 0) + 1 }));
        setFocus(areaId ? { id: areaId, from: "local" } : null);
        showMap();
      },
      placeFocusId: placeFocus?.id ?? null,
    };
  }, [placeFocus]);

  const counts = useMemo(() => {
    const nivel: Partial<Record<AlertLevel, number>> = {};
    const grau: Partial<Record<RiskGrade, number>> = {};
    const tipo = new Map<string, number>();
    for (const x of areas.features) {
      const p = x.properties;
      nivel[p.nivel] = (nivel[p.nivel] ?? 0) + 1;
      grau[p.grau] = (grau[p.grau] ?? 0) + 1;
      const t = p.tipologia ?? "Não informada";
      tipo.set(t, (tipo.get(t) ?? 0) + 1);
    }
    return { nivel, grau, tipo: [...tipo.entries()].sort((a, b) => b[1] - a[1]) };
  }, [areas]);

  const filtered = useMemo(() => {
    const out = areas.features.filter((x) => {
      const p = x.properties;
      if (f.niveis.length && !f.niveis.includes(p.nivel)) return false;
      if (f.graus.length && !f.graus.includes(p.grau)) return false;
      if (f.tipologia && (p.tipologia ?? "Não informada") !== f.tipologia) return false;
      if (f.pessoas && (p.pessoas ?? 0) < f.pessoas) return false;
      if (f.chuva72 && (p.chuva_72h ?? 0) < f.chuva72) return false;
      return true;
    });
    return out.sort(
      (a, b) => compareLevels(b.properties.nivel, a.properties.nivel) || (b.properties.pessoas ?? 0) - (a.properties.pessoas ?? 0),
    );
  }, [areas, f]);

  const active = f.niveis.length + f.graus.length + (f.tipologia ? 1 : 0) + (f.pessoas ? 1 : 0) + (f.chuva72 ? 1 : 0);
  const visibleIds = useMemo(() => (active ? filtered.map((x) => x.id) : null), [active, filtered]);
  const pessoas = filtered.reduce((s, x) => s + (x.properties.pessoas ?? 0), 0);

  // A lista mostra os 60 mais urgentes, mais o setor em foco se ele estiver fora desse corte.
  const shown = useMemo(() => {
    const top = filtered.slice(0, LIST_LIMIT);
    const extra = focus && !top.some((x) => x.id === focus.id) ? filtered.find((x) => x.id === focus.id) : undefined;
    return extra ? [extra, ...top] : top;
  }, [filtered, focus]);

  // Clique no mapa: rola a lista até o setor destacado.
  useEffect(() => {
    if (focus?.from !== "mapa") return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-id="${focus.id}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus, shown]);

  const toggle = <K extends "niveis" | "graus">(key: K, value: Filters[K][number]) =>
    setF((cur) => {
      const list = cur[key] as string[];
      return { ...cur, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  return (
    <div className={variant === "sala" ? "sr-sala-body" : "sr-explorer"} ref={rootRef}>
      <RiskMap
        areas={areas}
        visibleIds={visibleIds}
        focusId={focus?.id ?? null}
        zoomToFocus={focus?.from === "lista"}
        onSelect={(id) => setFocus({ id, from: "mapa" })}
        places={places}
        placeFocusId={placeFocus?.id ?? null}
        placeFocusTick={placeFocus?.n}
        onSelectPlace={(id) => setPlaceFocus((cur) => (cur?.id === id ? cur : { id, n: (cur?.n ?? 0) + 1 }))}
      />
      <aside className={variant === "sala" ? "sr-sala-side" : "sr-explorer-side"} aria-label="Setores">
        <section aria-labelledby="filtros-titulo">
          <div className="sr-row">
            <h2 id="filtros-titulo">Filtrar setores</h2>
            <button type="button" className="sr-link-button" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
              {showFilters ? "Esconder filtros" : `Mostrar filtros${active ? ` (${active})` : ""}`}
            </button>
          </div>
          {showFilters && (
            <div className="sr-filters">
              <fieldset>
                <legend>Nível agora</legend>
                <div className="sr-chips">
                  {ALERT_LEVELS.toReversed().map((l) => (
                    <Chip key={l} on={f.niveis.includes(l)} disabled={!counts.nivel[l]} onClick={() => toggle("niveis", l)}>
                      <span aria-hidden="true">{LEVEL_META[l].shape}</span> {LEVEL_META[l].label}{" "}
                      <span className="sr-chip-count">{counts.nivel[l] ?? 0}</span>
                    </Chip>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>Grau de risco do setor (SGB)</legend>
                <div className="sr-chips">
                  {(["muito_alto", "alto"] as const).map((g) => (
                    <Chip key={g} on={f.graus.includes(g)} disabled={!counts.grau[g]} onClick={() => toggle("graus", g)}>
                      {GRADE_LABEL[g]} <span className="sr-chip-count">{counts.grau[g] ?? 0}</span>
                    </Chip>
                  ))}
                </div>
              </fieldset>
              <div className="sr-filter-grid">
                <label>
                  Tipo de risco
                  <select value={f.tipologia} onChange={(e) => setF({ ...f, tipologia: e.target.value })}>
                    <option value="">Todos os tipos</option>
                    {counts.tipo.map(([t, n]) => (
                      <option key={t} value={t}>
                        {t} ({n})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Pessoas no setor
                  <select value={f.pessoas} onChange={(e) => setF({ ...f, pessoas: Number(e.target.value) })}>
                    {PESSOAS.map((o) => (
                      <option key={o.v} value={o.v}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Chuva em 72 h
                  <select value={f.chuva72} onChange={(e) => setF({ ...f, chuva72: Number(e.target.value) })}>
                    {CHUVA.map((o) => (
                      <option key={o.v} value={o.v}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {active > 0 && (
                <button type="button" className="sr-button sr-button-ghost sr-button-sm" onClick={() => setF(EMPTY)}>
                  Limpar filtros
                </button>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="lista-titulo">
          <h2 id="lista-titulo">
            {active ? `${filtered.length} de ${areas.features.length} setores` : `${areas.features.length} setores`}
          </h2>
          <p className="sr-muted sr-small">
            {pessoas.toLocaleString("pt-BR")} pessoas · do mais urgente para o menos urgente. Clique num setor da lista
            ou do mapa.
          </p>
          {filtered.length === 0 ? (
            <p className="sr-empty">Nenhum setor com esses filtros.</p>
          ) : (
            <ul className="sr-area-list" ref={listRef}>
              {shown.map((x) => (
                <AreaItem
                  key={x.id}
                  f={x}
                  focused={focus?.id === x.id}
                  onFocus={() => setFocus({ id: x.id, from: "lista" })}
                />
              ))}
            </ul>
          )}
          {filtered.length > LIST_LIMIT && (
            <p className="sr-muted sr-small">
              Mostrando os {LIST_LIMIT} mais urgentes. Use os filtros para afunilar.
            </p>
          )}
        </section>

        <ExplorerContext.Provider value={explorer}>{aside}</ExplorerContext.Provider>
      </aside>
    </div>
  );
}

function AreaItem({ f, focused, onFocus }: { f: Feature; focused: boolean; onFocus: () => void }) {
  const p = f.properties;
  return (
    <li className={focused ? "is-focused" : undefined} data-id={f.id}>
      <button type="button" onClick={onFocus} aria-pressed={focused}>
        <LevelBadge level={p.nivel} />
        <span className="sr-area-title">
          {p.tipologia ?? "Área de risco"} <span className="sr-muted">· grau {GRADE_LABEL[p.grau].toLowerCase()}</span>
        </span>
        <span className="sr-area-meta">
          {(p.pessoas ?? 0).toLocaleString("pt-BR")} pessoas · chuva 72 h {p.chuva_72h == null ? "sem estação" : `${p.chuva_72h} mm`}
        </span>
      </button>
      <Link href={`/setor/${f.id}`} className="sr-area-link">
        Ver setor
      </Link>
    </li>
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="sr-chip" aria-pressed={on} disabled={disabled && !on} onClick={onClick}>
      {children}
    </button>
  );
}
