import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { NotConfigured } from "@/components/not-configured";
import { HEALTH_LABEL, SOURCE_LABEL } from "@/components/source-list";
import { getSourcesStatus, isConfigured } from "@/lib/data";
import { num } from "@/lib/format";

export const metadata: Metadata = {
  title: "Saúde das fontes",
  description: "Quando cada fonte pública foi coletada, se respondeu e quão novo é o dado.",
};

const every = (s: number) => (s < 3600 ? `a cada ${Math.round(s / 60)} min` : s < 86400 ? `a cada ${Math.round(s / 3600)} h` : `a cada ${Math.round(s / 86400)} dias`);

export default function FontesPage() {
  return (
    <main className="sr-page">
      <header>
        <p className="sr-eyebrow">Transparência</p>
        <h1>Saúde das fontes de dados</h1>
        <p className="sr-lead">
          Todo número do Saracura vem de um órgão público. Aqui você vê quando cada fonte foi coletada, se respondeu e
          quão novo é o dado. Quando uma fonte atrasa, o painel avisa em vez de mostrar dado velho como se fosse atual.
        </p>
      </header>
      <Suspense fallback={<p className="sr-muted">Carregando…</p>}>
        <Status />
      </Suspense>
      <p className="sr-small sr-muted">
        Quer saber como os números são combinados? Veja <Link href="/metodologia">como calculamos</Link>.
      </p>
    </main>
  );
}

async function Status() {
  if (!isConfigured()) return <NotConfigured />;
  const rows = await getSourcesStatus();
  if (rows.length === 0) return <p className="sr-empty">Nenhuma fonte cadastrada.</p>;
  return (
    <div className="sr-source-cards">
      {rows.map((r) => (
        <section key={r.fonte} className="sr-card">
          <div className="sr-row">
            <h2>{SOURCE_LABEL[r.provedor] ?? r.nome}</h2>
            <span className={`sr-health sr-health-${r.saude}`}>
              <span className={`sr-dot sr-dot-${r.saude}`} aria-hidden="true" /> {HEALTH_LABEL[r.saude]}
            </span>
          </div>
          <p className="sr-muted sr-small">{r.nome} · coleta {every(r.intervalo_s)}</p>
          <dl className="sr-dl">
            <div>
              <dt>Última coleta</dt>
              <dd>{r.ultima_coleta ? <Freshness ts={r.ultima_coleta} /> : "nunca"}</dd>
            </div>
            <div>
              <dt>Dado mais recente</dt>
              <dd>{r.provedor === "sgb" ? "base cadastral" : r.dado_mais_recente ? <Freshness ts={r.dado_mais_recente} /> : "—"}</dd>
            </div>
            <div>
              <dt>Coletas nas últimas 24 h</dt>
              <dd>
                {num(r.coletas_24h)}
                {r.falhas_24h ? ` (${num(r.falhas_24h)} com falha)` : ""}
              </dd>
            </div>
            <div>
              <dt>Tempo de resposta</dt>
              <dd>{r.latencia_ms == null ? "—" : `${(r.latencia_ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`}</dd>
            </div>
          </dl>
        </section>
      ))}
    </div>
  );
}
