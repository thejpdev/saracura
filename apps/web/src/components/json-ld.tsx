import { absUrl } from "@/lib/site";

/**
 * Dados estruturados (schema.org em JSON-LD) para buscadores e assistentes de IA entenderem a página.
 * O "<" vira < para nenhum texto vindo do banco fechar a tag do script.
 */
export function JsonLd({ data }: { data: object | object[] }) {
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
  );
}

/** Trilha de navegação (Início › Estado › Município) no formato que o Google mostra no resultado. */
export function breadcrumbLd(itens: [nome: string, url: string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: itens.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  };
}

/** O painel como produto (páginas de venda): para quem é e o que faz. */
export function productLd({ url, publico, descricao }: { url: string; publico: string; descricao: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Saracura",
    url,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: "pt-BR",
    description: descricao,
    audience: { "@type": "Audience", audienceType: publico },
    areaServed: { "@type": "Country", name: "Brasil" },
    publisher: { "@id": absUrl("/#org") },
  };
}
