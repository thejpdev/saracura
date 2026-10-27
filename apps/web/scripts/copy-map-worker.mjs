// Copia o worker do MapLibre para public/: o bundler não o empacota sozinho (ver risk-map.tsx).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("maplibre-gl/package.json"));
mkdirSync("public/maplibre", { recursive: true });
copyFileSync(join(dist, "dist/maplibre-gl-worker.mjs"), "public/maplibre/maplibre-gl-worker.mjs");
