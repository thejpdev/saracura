"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { LEVEL_META, GRADE_LABEL } from "@saracura/core";
import type { GeoJSONSourceSpecification, Map as MlMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { levelColors, mapStyle, ReliefControl } from "@/components/map-style";
import type { AreaCollection } from "@/lib/types";

/** Ponto no mapa (escola, unidade de saúde, abrigo) sobre os setores. */
export type MapPlace = {
  id: string;
  nome: string;
  detalhe: string;
  lat: number;
  lon: number;
  /** "rio": estação de nível de rio, desenhada em azul. */
  tipo?: "rio";
};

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
  /** Locais como pinos; o em foco ganha destaque e o mapa vai até ele. */
  places?: MapPlace[];
  placeFocusId?: string | null;
  /** Muda a cada pedido de foco, para voltar ao mesmo local depois de mexer no mapa. */
  placeFocusTick?: number;
  onSelectPlace?: (id: string) => void;
};

export function RiskMap({
  areas,
  visibleIds = null,
  focusId = null,
  zoomToFocus = true,
  linkToArea = true,
  label = "Mapa das áreas de risco",
  onSelect,
  places,
  placeFocusId = null,
  placeFocusTick = 0,
  onSelectPlace,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const visibleIdsRef = useRef(visibleIds);
  const focusIdRef = useRef(focusId);
  const onSelectRef = useRef(onSelect);
  const onSelectPlaceRef = useRef(onSelectPlace);
  const placeFocusRef = useRef(`${placeFocusId}:${placeFocusTick}`);
  const placePopup = useRef<{ show: (p: MapPlace) => void } | null>(null);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onSelectPlaceRef.current = onSelectPlace;
  }, [onSelect, onSelectPlace]);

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
      // Bússola com inclinação: no relevo 3D ela mostra o giro e volta o norte para cima com um toque.
      m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      m.addControl(new ReliefControl("areas-fill"), "top-right");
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
        if (places?.length) {
          m.addSource("places", {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: places.map((p) => ({
                type: "Feature",
                geometry: { type: "Point", coordinates: [p.lon, p.lat] },
                properties: { id: p.id, tipo: p.tipo ?? "local" },
              })),
            },
          });
          m.addLayer({
            id: "places-dot",
            type: "circle",
            source: "places",
            paint: {
              "circle-radius": 6,
              "circle-color": ["match", ["get", "tipo"], "rio", c.river, c.ink] as unknown as string,
              "circle-stroke-color": c.stroke,
              "circle-stroke-width": 2,
            },
          });
          m.addLayer({
            id: "places-focus",
            type: "circle",
            source: "places",
            filter: ["==", ["get", "id"], ""],
            paint: {
              "circle-radius": 9,
              "circle-color": c.brand,
              "circle-stroke-color": c.stroke,
              "circle-stroke-width": 3,
            },
          });
          const pinPopup = new maplibregl.Popup({ closeButton: true, maxWidth: "260px", offset: 10 });
          placePopup.current = {
            show: (p) => {
              const el = document.createElement("div");
              el.className = "sr-popup";
              const t = document.createElement("strong");
              t.textContent = p.nome;
              const d = document.createElement("p");
              d.textContent = p.detalhe;
              el.append(t, d);
              pinPopup.setLngLat([p.lon, p.lat]).setDOMContent(el).addTo(m);
            },
          };
          m.on("click", "places-dot", (e) => {
            const id = String(e.features?.[0]?.properties?.id ?? "");
            const p = places.find((x) => x.id === id);
            if (!p) return;
            e.preventDefault(); // o clique no pino não abre o balão do setor embaixo
            placePopup.current?.show(p);
            m.setFilter("places-focus", ["==", ["get", "id"], id]);
            onSelectPlaceRef.current?.(id);
          });
          m.on("mouseenter", "places-dot", () => (m.getCanvas().style.cursor = "pointer"));
          m.on("mouseleave", "places-dot", () => (m.getCanvas().style.cursor = ""));
        }
        ready.current = true;
        applyFilter(m, visibleIdsRef.current);
        applyFocus(m, data.features, focusIdRef.current);

        const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "300px" });
        m.on("click", "areas-fill", (e) => {
          if (e.defaultPrevented) return;
          const f = e.features?.[0];
          if (!f) return;
          const p = f.properties as Record<string, string | number | null>;
          const nivelId = (p.nivel as keyof typeof LEVEL_META) ?? "normal";
          const nivel = LEVEL_META[nivelId] ?? LEVEL_META.normal;
          const no = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, texto?: string) => {
            const n = document.createElement(tag);
            if (cls) n.className = cls;
            if (texto != null) n.textContent = texto;
            return n;
          };
          const el = no("div", "sr-popup sr-popup-setor");
          // cabeçalho: tipo do setor em destaque e o nível de agora com forma + palavra + cor
          const head = no("div", "sr-popup-head");
          head.append(no("span", "sr-popup-eyebrow", "Setor de risco"), no("strong", "sr-popup-title", String(p.tipologia ?? "Área de risco")));
          const badge = no("span", `sr-badge sr-level-${nivelId}`);
          badge.append(no("span", undefined, nivel.shape), document.createTextNode(` ${nivel.label}`));
          head.append(badge);
          el.append(head);
          // números principais: pessoas e grau
          const kpis = no("div", "sr-popup-kpis");
          const kpi = (valor: string, rotulo: string) => {
            const d = no("div", "sr-popup-kpi");
            d.append(no("span", "sr-popup-kpi-valor", valor), no("span", "sr-popup-kpi-rotulo", rotulo));
            return d;
          };
          kpis.append(
            kpi(p.pessoas == null ? "—" : Number(p.pessoas).toLocaleString("pt-BR"), "pessoas no setor"),
            kpi(GRADE_LABEL[p.grau as keyof typeof GRADE_LABEL] ?? String(p.grau ?? "—"), "grau de risco"),
          );
          el.append(kpis);
          // chuva medida nas estações a até 10 km
          const chuva = no("div", "sr-popup-chuva");
          if (p.chuva_24h == null && p.chuva_72h == null) {
            chuva.append(no("span", "sr-popup-sem", "Sem estação de chuva a até 10 km"));
          } else {
            chuva.append(
              kpi(p.chuva_24h == null ? "—" : `${p.chuva_24h} mm`, "chuva em 24 h"),
              kpi(p.chuva_72h == null ? "—" : `${p.chuva_72h} mm`, "chuva em 72 h"),
            );
          }
          el.append(chuva);
          if (linkToArea) {
            const a = no("a", "sr-button sr-button-sm sr-popup-botao", "Ver setor");
            a.setAttribute("href", `/setor/${p.id}`);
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
  }, [areas, linkToArea, places]);

  // Filtros e foco mudam sem recriar o mapa.
  useEffect(() => {
    visibleIdsRef.current = visibleIds;
    if (mapRef.current && ready.current) applyFilter(mapRef.current, visibleIds);
  }, [visibleIds]);
  useEffect(() => {
    focusIdRef.current = focusId;
    if (mapRef.current && ready.current) applyFocus(mapRef.current, areas.features, focusId, zoomToFocus);
  }, [focusId, zoomToFocus, areas]);

  useEffect(() => {
    const key = `${placeFocusId}:${placeFocusTick}`;
    if (key === placeFocusRef.current) return;
    placeFocusRef.current = key;
    const m = mapRef.current;
    const p = places?.find((x) => x.id === placeFocusId);
    if (!m || !ready.current || !p) return;
    m.setFilter("places-focus", ["==", ["get", "id"], p.id]);
    m.flyTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 16), duration: 600 });
    placePopup.current?.show(p);
  }, [placeFocusId, placeFocusTick, places]);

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
