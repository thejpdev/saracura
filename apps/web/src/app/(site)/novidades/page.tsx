import type { Metadata } from "next";
import { NewsTimeline } from "@/components/news-timeline";
import { NOVIDADES } from "@/content/novidades";

export const metadata: Metadata = {
  title: "Novidades",
  description: "O que mudou no Saracura: cada funcionalidade nova, quando chegou e o que ela faz.",
};

export default function NovidadesPage() {
  return (
    <main className="sr-page sr-news">
      <header className="sr-news-head">
        <p className="sr-eyebrow">Novidades</p>
        <h1>O que há de novo no Saracura</h1>
        <p className="sr-lead">Cada funcionalidade nova, quando chegou e o que ela faz.</p>
      </header>
      <NewsTimeline novidades={NOVIDADES} />
    </main>
  );
}
