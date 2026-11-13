import type { MetadataRoute } from "next";

// os valores de cor precisam ser literais aqui (mesmos de --sr-bg e --sr-brand-700 em tokens.css)
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Saracura",
    short_name: "Saracura",
    description: "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.",
    lang: "pt-BR",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f6f2",
    theme_color: "#0b4f4a",
    categories: ["weather", "news", "utilities"],
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // ícone sem cantos arredondados, para o Android recortar no formato do aparelho
      { src: "/icone-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Acontecendo agora", url: "/agora", icons: [{ src: "/icone-192.png", sizes: "192x192" }] },
      { name: "Painel", url: "/painel", icons: [{ src: "/icone-192.png", sizes: "192x192" }] },
    ],
  };
}
