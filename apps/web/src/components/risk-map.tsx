"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { LEVEL_META, GRADE_LABEL } from "@saracura/core";
import type { GeoJSONSourceSpecification, Map as MlMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { levelColors, mapStyle } from "@/components/map-style";
import type { AreaCollection } from "@/lib/types";

type Props = {
  areas: AreaCollection;
  /** Ids visíveis (filtros da sala). Nulo mostra todos. */
  visibleIds?: string[] | null;
  /** Setor para destacar (clique na lista ou no mapa). */
  focusId?: string | null;
  /** Enquadra o setor em foco. Falso quando o clique veio do próprio mapa. */
  zoomToFocus?: boolean;
  /** Mostra o link "Ver detalhes do setor" no balão. */
  linkToArea?: boolean;
  label?: string;
  /** Clique num setor do mapa (a lista ao lado destaca o mesmo setor). */
  onSelect?: (id: string) => void;
};

export function RiskMap({
  areas,
  visibleIds = null,
  focusId = null,
  zoomToFocus = true,
  linkToArea = true,
  label = "Mapa das áreas de risco",
  onSelect,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const visibleIdsRef = useRef(visibleIds);
  const focusIdRef = useRef(focusId);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let map: MlMap | undefined;
    let cancelled = false;
    ready.current = false;

    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !container.current) return;
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs"); // copiado por scripts/copy-map-worker.mjs
      const c = levelColors();
      // Enquadra os setores (o limite do município costuma ser grande demais para vê-los); sem setor, o
      // município; sem nenhum dos dois, o Brasil inteiro.
      const bbox = bounds(areas.features.map((f) => f.geometry.coordinates)) ?? areas.bbox ?? [-74, -34, -34, 5.5];
      // O id do setor vai também para as propriedades: o filtro do mapa lê propriedades.
      const data = {
        ...areas,
        features: areas.features.map((f) => ({ ...f, properties: { ...f.properties, id: f.id } })),
      };

      const m = new maplibregl.Map({
        container: container.current,
        style: mapStyle(),
        bounds: bbox,
        fitBoundsOptions: { padding: 40, maxZoom: 15 },
        attributionControl: { compact: true },
      });
      map = m;
      mapRef.current = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      // O cartão muda de tamanho (celular, filtros abrindo): o mapa acompanha.
      const ro = new ResizeObserver(() => m.resize());
      ro.observe(container.current);
      m.once("remove", () => ro.disconnect());

      m.on("load", () => {
        m.addSource("areas", { type: "geojson", data: data as unknown as GeoJSONSourceSpecification["data"] });
        const byLevel = [
          "match", ["get", "nivel"],
          "atencao", c.atencao,
          "alerta", c.alerta,
          "alerta_maximo", c.alerta_maximo,
          c.normal,
        ] as unknown as string;
        m.addLayer({
          id: "areas-fill",
          type: "fill",
          source: "areas",
          paint: {
            "fill-color": byLevel,
            "fill-opacity": ["match", ["get", "nivel"], "normal", 0.18, 0.45],
          },
        });
        m.addLayer({
          id: "areas-line",
          type: "line",
          source: "areas",
          paint: {
            "line-color": byLevel,
            "line-width": ["match", ["get", "grau"], "muito_alto", 2, "alto", 1.5, 1],
          },
        });
        m.addLayer({
          id: "areas-focus",
          type: "line",
          source: "areas",
          filter: ["==", ["get", "id"], ""],
          paint: { "line-color": c.brand, "line-width": 4 },
        });
        ready.current = true;
        applyFilter(m, visibleIdsRef.current);
        applyFocus(m, data.features, focusIdRef.current);

        const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "280px" });
        m.on("click", "areas-fill", (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const p = f.properties as Record<string, string | number | null>;
          const nivel = LEVEL_META[(p.nivel as keyof typeof LEVEL_META) ?? "normal"];
          const el = document.createElement("div");
          el.className = "sr-popup";
          const rows: [string, string][] = [
            ["Nível agora", `${nivel.shape} ${nivel.label}`],
            ["Grau do setor", GRADE_LABEL[p.grau as keyof typeof GRADE_LABEL] ?? String(p.grau)],
            ["Pessoas no setor", p.pessoas == null ? "—" : Number(p.pessoas).toLocaleString("pt-BR")],
            ["Chuva 24 h", p.chuva_24h == null ? "sem estação a 10 km" : `${p.chuva_24h} mm`],
            ["Chuva 72 h", p.chuva_72h == null ? "—" : `${p.chuva_72h} mm`],
          ];
          const title = document.createElement("strong");
          title.textContent = String(p.tipologia ?? "Área de risco");
          el.append(title);
          const dl = document.createElement("dl");
          for (const [k, v] of rows) {
            const dt = document.createElement("dt");
            dt.textContent = k;
            const dd = document.createElement("dd");
            dd.textContent = v;
            dl.append(dt, dd);
          }
          el.append(dl);
          if (linkToArea) {
            const a = document.createElement("a");
            a.href = `/setor/${p.id}`;
            a.className = "sr-popup-link";
            a.textContent = "Ver setor →";
            el.append(a);
          }
          popup.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
          onSelectRef.current?.(String(p.id));
        });
        m.on("mouseenter", "areas-fill", () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", "areas-fill", () => (m.getCanvas().style.cursor = ""));
      });
    });

    return () => {
      cancelled = true;
      ready.current = false;
      mapRef.current = null;
      map?.remove();
    };
  }, [areas, linkToArea]);

  // Filtros e foco mudam sem recriar o mapa.
  useEffect(() => {
    visibleIdsRef.current = visibleIds;
    if (mapRef.current && ready.current) applyFilter(mapRef.current, visibleIds);
  }, [visibleIds]);
  useEffect(() => {
    focusIdRef.current = focusId;
    if (mapRef.current && ready.current) applyFocus(mapRef.current, areas.features, focusId, zoomToFocus);
  }, [focusId, zoomToFocus, areas]);

  return <div ref={container} className="sr-map" role="region" aria-label={label} />;
}

function applyFilter(m: MlMap, ids: string[] | null) {
  const filter = ids ? (["in", ["get", "id"], ["literal", ids]] as never) : null;
  m.setFilter("areas-fill", filter);
  m.setFilter("areas-line", filter);
}

function applyFocus(m: MlMap, features: AreaCollection["features"], id: string | null, zoom = true) {
  m.setFilter("areas-focus", ["==", ["get", "id"], id ?? ""]);
  if (!id || !zoom) return;
  const f = features.find((x) => x.id === id);
  if (!f) return;
  const b = bounds(f.geometry.coordinates);
  if (b) m.fitBounds(b, { padding: 80, maxZoom: 16, duration: 600 });
}

/** Retângulo de qualquer geometria GeoJSON (coordenadas aninhadas). */
function bounds(coords: unknown): [number, number, number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (c: unknown) => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as number[];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  walk(coords);
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}
