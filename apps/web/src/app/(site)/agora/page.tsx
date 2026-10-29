import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LiveFeed } from "@/components/live-feed";
import { getRecentEvents } from "@/lib/data";
import { UF_NOME } from "@/lib/uf";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Acontecendo agora",
  description: "Municípios que subiram de nível, avisos de perigo do INMET e chuva forte nas últimas 48 horas.",
  path: "/agora",
});

export default function AgoraPage(props: PageProps<"/agora">) {
  return (
    <main className="sr-page">
      <header className="sr-hero">
        <p className="sr-eyebrow">
          <Link href="/">Brasil agora</Link> › Acontecendo agora
        </p>
        <h1>
          <span className="sr-live-dot" aria-hidden="true" /> Acontecendo agora
        </h1>
        <p className="sr-lead">
          Só o que mudou e importa nas últimas 48 h: município que subiu de nível, aviso de perigo do INMET e chuva forte
          medida. A lista se atualiza sozinha a cada minuto.
        </p>
      </header>
      <Suspense fallback={<p className="sr-muted">Carregando…</p>}>
        <Feed searchParams={props.searchParams} />
      </Suspense>
      <p className="sr-small sr-muted">
        Para não virar ruído, cada município aparece no máximo uma vez por nível a cada 6 h, e vários municípios do
        mesmo estado subindo juntos viram um item só. <Link href="/metodologia">Como calculamos</Link>.
      </p>
    </main>
  );
}

async function Feed({ searchParams }: Pick<PageProps<"/agora">, "searchParams">) {
  const { uf: raw } = await searchParams;
  const uf = typeof raw === "string" && UF_NOME[raw.toUpperCase()] ? raw.toUpperCase() : null;
  const eventos = await getRecentEvents(100, uf);
  return (
    <section className="sr-card" aria-labelledby="lista">
      <div className="sr-row">
        <h2 id="lista">{uf ? UF_NOME[uf] : "Brasil inteiro"}</h2>
        <nav aria-label="Filtrar por estado" className="sr-uf-filter">
          <Link href="/agora" aria-current={uf ? undefined : "page"}>
            Todos
          </Link>
          {Object.keys(UF_NOME).map((u) => (
            <Link key={u} href={`/agora?uf=${u.toLowerCase()}`} aria-current={u === uf ? "page" : undefined}>
              {u}
            </Link>
          ))}
        </nav>
      </div>
      <LiveFeed key={uf ?? "br"} initial={eventos} limit={100} uf={uf} />
    </section>
  );
}
