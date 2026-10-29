import type { Metadata } from "next";

export const SITE_NAME = "Saracura";
export const SITE_DESCRIPTION =
  "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.";

/**
 * Endereço público do site (SARACURA_SITE_URL), base das URLs canônicas, do sitemap, do robots.txt,
 * do llms.txt e das imagens de compartilhamento. Sem a variável, usa o endereço local de desenvolvimento.
 */
export function siteUrl(): URL {
  try {
    if (process.env.SARACURA_SITE_URL) return new URL(process.env.SARACURA_SITE_URL);
  } catch {
    // endereço mal escrito: cai no local em vez de derrubar o build
  }
  return new URL("http://localhost:3000");
}

/** URL absoluta de um caminho do site. */
export function absUrl(path: string): string {
  return new URL(path, siteUrl()).toString();
}

/**
 * Imagem de compartilhamento padrão (app/opengraph-image.png). Repetida aqui porque um openGraph definido na
 * página substitui por inteiro o do layout, inclusive a imagem do arquivo.
 */
const OG_IMAGE = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Saracura: copiloto de Defesa Civil. Antes da chuva, o plano.",
};

/**
 * Metadados de uma página pública: título, descrição, endereço canônico e a prévia de compartilhamento
 * (Open Graph e cartão do X). O openGraph da página substitui o do layout, por isso repete nome e idioma.
 */
export function pageMeta({ title, description, path }: { title: string; description?: string; path: string }): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: SITE_NAME, locale: "pt_BR", type: "website", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE] },
  };
}

/** Páginas de acesso e busca: o robô segue os links, mas não guarda a página no índice. */
export const NOINDEX: Metadata["robots"] = { index: false, follow: true };
