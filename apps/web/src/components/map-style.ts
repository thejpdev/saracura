import type { IControl, Map as MlMap } from "maplibre-gl";

// Mapa base vetorial gratuito e sem chave (OpenFreeMap). Cor fica reservada aos níveis de risco.
const STYLE = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

export const mapStyle = () => (window.matchMedia("(prefers-color-scheme: dark)").matches ? STYLE.dark : STYLE.light);

/** As cores do mapa saem dos mesmos tokens CSS da interface. */
export function levelColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    normal: v("--sr-level-normal-fg"),
    atencao: v("--sr-level-atencao-bg"),
    alerta: v("--sr-level-alerta-bg"),
    alerta_maximo: v("--sr-level-maximo-bg"),
    brand: v("--sr-brand-500"),
    ink: v("--sr-text"),
    river: v("--sr-info"), // azul só para as estações de rio no mapa
    stroke: v("--sr-surface"),
  };
}

// Relevo: modelo de elevação aberto Terrain Tiles (Mapzen, no AWS Open Data), sem chave e sem custo.
const DEM = {
  type: "raster-dem",
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  encoding: "terrarium",
  tileSize: 256,
  maxzoom: 15,
  attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Elevação: Terrain Tiles (Mapzen)</a>',
} as const;

/**
 * Botão "3D" do mapa: inclina a vista, levanta o terreno, sombreia as encostas e, onde o OpenStreetMap tem
 * prédios mapeados, mostra os prédios em volume. Desligado, o mapa volta a ser plano e visto de cima.
 * `antes`: camada sob a qual entram sombra e prédios, para não cobrir os setores.
 */
export class ReliefControl implements IControl {
  private map?: MlMap;
  private box?: HTMLDivElement;
  private on = false;
  constructor(private antes?: string) {}

  onAdd(map: MlMap) {
    this.map = map;
    const box = document.createElement("div");
    box.className = "maplibregl-ctrl maplibregl-ctrl-group sr-map-3d";
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "3D";
    b.title = "Relevo 3D";
    b.setAttribute("aria-label", "Mostrar relevo em 3D");
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      this.on = !this.on;
      b.setAttribute("aria-pressed", String(this.on));
      this.apply();
    });
    box.append(b);
    this.box = box;
    return box;
  }

  onRemove() {
    this.box?.remove();
    this.map = undefined;
  }

  private apply() {
    const m = this.map;
    if (!m || !m.isStyleLoaded()) return;
    if (this.on && !m.getSource("relevo")) this.addLayers(m);
    const vis = this.on ? "visible" : "none";
    for (const id of ["relevo-sombra", "relevo-predios"]) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", vis);
    m.setTerrain(this.on ? { source: "relevo", exaggeration: 1.5 } : null);
    m.easeTo({ pitch: this.on ? 60 : 0, bearing: this.on ? m.getBearing() : 0, duration: 800 });
  }

  private addLayers(m: MlMap) {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    const antes = this.antes && m.getLayer(this.antes) ? this.antes : undefined;
    // Duas fontes do mesmo dado: o MapLibre recomenda separar terreno e sombra (cada um pede outro zoom).
    m.addSource("relevo", { ...DEM, tiles: [...DEM.tiles] });
    m.addSource("relevo-sombra", { ...DEM, tiles: [...DEM.tiles] });
    m.addLayer(
      {
        id: "relevo-sombra",
        type: "hillshade",
        source: "relevo-sombra",
        paint: {
          "hillshade-exaggeration": 0.4,
          "hillshade-shadow-color": v("--sr-text"),
          "hillshade-highlight-color": v("--sr-surface"),
          "hillshade-accent-color": v("--sr-text-muted"),
        },
      },
      antes,
    );
    // Prédios do OpenStreetMap, que já vêm no mapa base do OpenFreeMap (altura quando informada, senão 6 m).
    if (m.getSource("openmaptiles")) {
      m.addLayer(
        {
          id: "relevo-predios",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 14,
          paint: {
            "fill-extrusion-color": v("--sr-surface-2"),
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.85,
          },
        },
        antes,
      );
    }
  }
}
