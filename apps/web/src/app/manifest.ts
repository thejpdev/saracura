import type { MetadataRoute } from "next";

// os valores de cor precisam ser literais aqui (mesmos de --sr-bg e --sr-brand-700 em tokens.css)
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Saracura",
    short_name: "Saracura",
    description: "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.",
    lang: "pt-BR",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f6f2",
    theme_color: "#0b4f4a",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
