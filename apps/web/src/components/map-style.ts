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
