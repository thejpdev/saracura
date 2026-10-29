import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MunicipalitySearch } from "@/components/municipality-search";
import { searchMunicipalities } from "@/lib/data";
import { NOINDEX } from "@/lib/site";

export const metadata: Metadata = { title: "Buscar município", robots: NOINDEX };

export default function BuscaPage(props: PageProps<"/busca">) {
  return (
    <main className="sr-page sr-page-narrow">
      <h1>Buscar município</h1>
      <MunicipalitySearch tamanho="grande" />
      <Suspense fallback={<p className="sr-muted">Buscando…</p>}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Results({ searchParams }: Pick<PageProps<"/busca">, "searchParams">) {
  const { q } = await searchParams;
  const term = typeof q === "string" ? q : "";
  if (term.trim().length < 2) return <p className="sr-muted">Digite pelo menos duas letras do nome.</p>;
  const hits = await searchMunicipalities(term, 20);
  if (hits.length === 0) return <p className="sr-empty">Nenhum município encontrado para “{term}”.</p>;
  return (
    <ul className="sr-mun-list">
      {hits.map((h) => (
        <li key={h.ibge}>
          <Link href={`/${h.slug}`}>
            {h.nome} <span className="sr-muted">{h.uf}</span>
            <span className="sr-small sr-muted sr-block">
              {h.tem_setor ? "com áreas de risco mapeadas" : "sem setor mapeado"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
