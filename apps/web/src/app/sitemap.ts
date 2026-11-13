import type { MetadataRoute } from "next";
import { NOVIDADES } from "@/content/novidades";
import { getSitemapMunicipalities } from "@/lib/data";
import { absUrl } from "@/lib/site";
import { UF_NOME } from "@/lib/uf";

/** Páginas públicas para os buscadores. O painel e o login ficam de fora (ver robots.ts). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const ufs = Object.keys(UF_NOME);
  const fixas: MetadataRoute.Sitemap = [
    { url: absUrl("/"), changeFrequency: "hourly", priority: 1 },
    { url: absUrl("/agora"), changeFrequency: "hourly", priority: 0.8 },
    { url: absUrl("/para-prefeituras"), changeFrequency: "monthly", priority: 0.9 },
    { url: absUrl("/para-empresas"), changeFrequency: "monthly", priority: 0.9 },
    { url: absUrl("/contato"), changeFrequency: "yearly", priority: 0.7 },
    { url: absUrl("/metodologia"), changeFrequency: "monthly", priority: 0.8 },
    { url: absUrl("/el-nino"), changeFrequency: "monthly", priority: 0.7 },
    { url: absUrl("/novidades"), lastModified: NOVIDADES[0]?.data, changeFrequency: "weekly", priority: 0.6 },
    { url: absUrl("/fontes"), changeFrequency: "daily", priority: 0.4 },
    { url: absUrl("/status"), changeFrequency: "daily", priority: 0.3 },
  ];
  const estados = ufs.map((uf) => ({
    url: absUrl(`/estado/${uf.toLowerCase()}`),
    changeFrequency: "hourly" as const,
    priority: 0.7,
  }));
  let municipios: string[] = [];
  try {
    municipios = await getSitemapMunicipalities(ufs);
  } catch (e) {
    // banco fora do ar: publica o sitemap só com as páginas fixas em vez de falhar
    console.error(e);
  }
  return [
    ...fixas,
    ...estados,
    ...municipios.map((slug) => ({ url: absUrl(`/${slug}`), changeFrequency: "hourly" as const, priority: 0.6 })),
  ];
}
