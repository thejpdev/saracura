"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { LEVEL_META, GRADE_LABEL } from "@saracura/core";
import type { GeoJSONSourceSpecification, Map as MlMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { AreaCollection } from "@/lib/types";

// Mapa base vetorial gratuito e sem chave (OpenFreeMap). Cor fica reservada às áreas de risco.
const STYLE = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

/** As cores do mapa saem dos mesmos tokens CSS da interface. */
function levelColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    normal: v("--sr-level-normal-fg"),
    atencao: v("--sr-level-atencao-bg"),
    alerta: v("--sr-level-alerta-bg"),
    alerta_maximo: v("--sr-level-maximo-bg"),
    brand: v("--sr-brand-500"),
  };
}

export function RiskMap({ areas }: { areas: AreaCollection }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: MlMap | undefined;
    let cancelled = false;

    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !container.current) return;
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs"); // copiado por scripts/copy-map-worker.mjs
      const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const c = levelColors();
      const bbox = areas.bbox ?? [-74, -34, -34, 5.5]; // sem limite do município: Brasil inteiro

      const m = new maplibregl.Map({
        container: container.current,
        style: dark ? STYLE.dark : STYLE.light,
        bounds: bbox,
        fitBoundsOptions: { padding: 24 },
        attributionControl: { compact: true },
      });
      map = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      m.on("load", () => {
        m.addSource("areas", { type: "geojson", data: areas as unknown as GeoJSONSourceSpecification["data"] });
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

        const popup = new maplibregl.Popup({ closeButton: false, maxWidth: "260px" });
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
            ["Chuva 24 h", p.chuva_24h == null ? "sem estação próxima" : `${p.chuva_24h} mm`],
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
          popup.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        });
        m.on("mouseenter", "areas-fill", () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", "areas-fill", () => (m.getCanvas().style.cursor = ""));
      });
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [areas]);

  return <div ref={container} className="sr-map" role="region" aria-label="Mapa das áreas de risco" />;
}
