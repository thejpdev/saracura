"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MlMap, Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { mapStyle } from "@/components/map-style";

export type Ponto = { lat: number; lon: number };

/**
 * Mapinha para conferir um ponto: pino arrastável e clique para mudar de lugar. Mesmo mapa base dos outros mapas
 * (OpenFreeMap), sem os setores.
 */
export function PointMap({ value, onChange }: { value: Ponto; onChange: (p: Ponto) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const inicial = useRef(value);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    let map: MlMap | undefined;
    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !container.current) return;
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const { lat, lon } = inicial.current;
      const m = new maplibregl.Map({
        container: container.current,
        style: mapStyle(),
        center: [lon, lat],
        zoom: 16,
        attributionControl: { compact: true },
      });
      map = m;
      mapRef.current = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      const color = getComputedStyle(document.documentElement).getPropertyValue("--sr-brand-500").trim();
      const marker = new maplibregl.Marker({ draggable: true, color }).setLngLat([lon, lat]).addTo(m);
      markerRef.current = marker;
      const mover = (lng: number, la: number) =>
        onChangeRef.current({ lat: Number(la.toFixed(6)), lon: Number(lng.toFixed(6)) });
      marker.on("dragend", () => {
        const p = marker.getLngLat();
        mover(p.lng, p.lat);
      });
      m.on("click", (e) => {
        marker.setLngLat(e.lngLat);
        mover(e.lngLat.lng, e.lngLat.lat);
      });
    });
    return () => {
      cancelled = true;
      mapRef.current = null;
      markerRef.current = null;
      map?.remove();
    };
  }, []);

  // Ponto novo vindo de fora (busca, GPS): leva o pino e o mapa até lá
  useEffect(() => {
    const m = mapRef.current;
    const mk = markerRef.current;
    if (!m || !mk) return;
    const atual = mk.getLngLat();
    if (Math.abs(atual.lat - value.lat) < 1e-6 && Math.abs(atual.lng - value.lon) < 1e-6) return;
    mk.setLngLat([value.lon, value.lat]);
    m.flyTo({ center: [value.lon, value.lat], zoom: Math.max(m.getZoom(), 16), duration: 500 });
  }, [value]);

  return <div ref={container} className="sr-point-map" role="region" aria-label="Mapa para conferir a localização" />;
}
