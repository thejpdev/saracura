import { JsonLd } from "@/components/json-ld";
import { InstalarApp } from "@/components/pwa";
import { SiteHeader } from "@/components/site-header";
import { SITE_DESCRIPTION, SITE_NAME, absUrl } from "@/lib/site";

/** Quem é o Saracura e como buscar um município, para buscadores e assistentes de IA. */
const SITE_LD = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": absUrl("/#org"),
    name: SITE_NAME,
    url: absUrl("/"),
    logo: absUrl("/icone-512.png"),
    description: SITE_DESCRIPTION,
    areaServed: { "@type": "Country", name: "Brasil" },
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": absUrl("/#site"),
    name: SITE_NAME,
    url: absUrl("/"),
    inLanguage: "pt-BR",
    publisher: { "@id": absUrl("/#org") },
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: absUrl("/busca?q={search_term_string}") },
      "query-input": "required name=search_term_string",
    },
  },
];

/** Páginas públicas: cabeçalho do site. O painel (/painel) tem o próprio layout. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <JsonLd data={SITE_LD} />
      <SiteHeader />
      {children}
      <InstalarApp />
    </>
  );
}
