"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { LEVEL_META, type AlertLevel } from "@saracura/core";
import type { Map as MlMap } from "maplibre-gl";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { levelColors, mapStyle } from "@/components/map-style";
import type { NationalOverview } from "@/lib/types";

/**
 * Mapa do Brasil: um ponto por município com setor de risco mapeado, colorido pelo nível agora.
 * Ponto maior = mais pessoas em setores de risco. Clique abre a página do município.
 */
export function BrazilMap({ pontos }: { pontos: NationalOverview["pontos"] }) {
  const container = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    let map: MlMap | undefined;
    let cancelled = false;

    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !container.current) return;
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const c = levelColors();
      const order: AlertLevel[] = ["normal", "atencao", "alerta", "alerta_maximo"];
      const data = {
        type: "FeatureCollection" as const,
        features: pontos.map(([slug, lon, lat, nivel, pessoas, nome]) => ({
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: [lon, lat] },
          properties: { slug, nome: nome ?? nameFromSlug(slug), nivel, pessoas, ordem: order.indexOf(nivel) },
        })),
      };

      const m = new maplibregl.Map({
        container: container.current,
        style: mapStyle(),
        bounds: [-74, -34, -34, 5.5],
        fitBoundsOptions: { padding: 12 },
        attributionControl: { compact: true },
        cooperativeGestures: true,
      });
      map = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      m.on("load", () => {
        m.addSource("mun", { type: "geojson", data });
        m.addLayer({
          id: "mun",
          type: "circle",
          source: "mun",
          layout: { "circle-sort-key": ["get", "ordem"] },
          paint: {
            "circle-color": [
              "match", ["get", "nivel"],
              "atencao", c.atencao,
              "alerta", c.alerta,
              "alerta_maximo", c.alerta_maximo,
              c.normal,
            ] as unknown as string,
            "circle-radius": ["interpolate", ["linear"], ["sqrt", ["get", "pessoas"]], 0, 2.5, 100, 5, 400, 11],
            "circle-opacity": ["match", ["get", "nivel"], "normal", 0.45, 0.9],
            "circle-stroke-width": ["match", ["get", "nivel"], "normal", 0, 1],
            "circle-stroke-color": c.stroke,
          },
        });

        const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
        m.on("mousemove", "mun", (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const p = f.properties as { slug: string; nome: string; nivel: AlertLevel; pessoas: number };
          m.getCanvas().style.cursor = "pointer";
          const meta = LEVEL_META[p.nivel];
          const el = document.createElement("div");
          el.className = "sr-popup";
          const name = document.createElement("strong");
          name.textContent = p.nome;
          const info = document.createElement("div");
          info.textContent = `${meta.shape} ${meta.label} · ${Number(p.pessoas).toLocaleString("pt-BR")} pessoas em setores de risco`;
          const hint = document.createElement("div");
          hint.className = "sr-small";
          hint.textContent = "Clique para abrir";
          el.append(name, info, hint);
          popup.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        });
        m.on("mouseleave", "mun", () => {
          m.getCanvas().style.cursor = "";
          popup.remove();
        });
        m.on("click", "mun", (e) => {
          const slug = e.features?.[0]?.properties?.slug;
          if (slug) router.push(`/${slug}`);
        });
      });
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [pontos, router]);

  return <div ref={container} className="sr-map sr-map-brasil" role="region" aria-label="Mapa do Brasil com o nível de cada município" />;
}

/** "visconde-do-rio-branco-mg" → "Visconde Do Rio Branco (MG)": reserva enquanto o banco não manda o nome. */
function nameFromSlug(slug: string) {
  const parts = slug.split("-");
  const uf = parts.pop()?.toUpperCase();
  const small = new Set(["de", "da", "do", "das", "dos", "e"]);
  const nome = parts.map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
  return `${nome} (${uf})`;
}
