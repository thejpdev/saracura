import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { NotConfigured } from "@/components/not-configured";
import { HEALTH_LABEL, SOURCE_LABEL } from "@/components/source-list";
import { getSourcesStatus, isConfigured } from "@/lib/data";
import { num } from "@/lib/format";
import type { SourceStatus } from "@/lib/types";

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

const PARA_QUE: Record<string, string> = {
  cemaden: "Chuva medida nos pluviômetros automáticos, em leituras de 10 em 10 minutos.",
  inmet: "Avisos de chuva forte, com a área do aviso e os municípios atingidos.",
  ana: "Chuva e nível dos rios nas estações telemétricas da Agência Nacional de Águas.",
  sgb: "Mapa dos setores de risco alto e muito alto, com as pessoas e moradias em cada um.",
};

const PIOR: SourceStatus["saude"][] = ["sem_dados", "atrasada", "desativada", "ok"];

async function Status() {
  if (!isConfigured()) return <NotConfigured />;
  const rows = await getSourcesStatus();
  if (rows.length === 0) return <p className="sr-empty">Nenhuma fonte cadastrada.</p>;
  const ativas = rows.filter((r) => r.saude !== "desativada");
  const emDia = ativas.filter((r) => r.saude === "ok").length;
  const pior = PIOR.find((h) => ativas.some((r) => r.saude === h)) ?? "ok";
  return (
    <>
      <p className={`sr-source-summary sr-source-summary-${pior}`} role="status">
        <span className={`sr-dot sr-dot-${pior}`} aria-hidden="true" />
        <strong>
          {emDia} de {ativas.length} fontes em dia
        </strong>
        <span className="sr-muted">
          {emDia === ativas.length
            ? "Todos os dados estão chegando no tempo esperado."
            : "Onde uma fonte atrasa, as páginas mostram a idade do dado ao lado do número."}
        </span>
      </p>
      <div className="sr-source-cards">
        {rows.map((r) => (
          <section key={r.fonte} className="sr-card sr-source-card">
            <header className="sr-row">
              <h2>{SOURCE_LABEL[r.provedor] ?? r.nome}</h2>
              <span className={`sr-health sr-health-${r.saude}`}>
                <span className={`sr-dot sr-dot-${r.saude}`} aria-hidden="true" /> {HEALTH_LABEL[r.saude]}
              </span>
            </header>
            {PARA_QUE[r.provedor] && <p className="sr-source-purpose">{PARA_QUE[r.provedor]}</p>}
            <dl className="sr-source-stats">
              <div>
                <dt>Última coleta</dt>
                <dd>{r.ultima_coleta ? <Freshness ts={r.ultima_coleta} /> : "nunca"}</dd>
              </div>
              <div>
                <dt>Dado mais recente</dt>
                <dd>
                  {r.provedor === "sgb" ? (
                    "base cadastral"
                  ) : r.dado_mais_recente ? (
                    <Freshness ts={r.dado_mais_recente} />
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>Coletas em 24 h</dt>
                <dd>
                  {num(r.coletas_24h)}
                  {r.falhas_24h ? <span className="sr-source-fail"> · {num(r.falhas_24h)} com falha</span> : null}
                </dd>
              </div>
              <div>
                <dt>Tempo de resposta</dt>
                <dd>
                  {r.latencia_ms == null
                    ? "—"
                    : `${(r.latencia_ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`}
                </dd>
              </div>
            </dl>
            <p className="sr-small sr-muted sr-source-origin">
              {r.nome} · coleta {every(r.intervalo_s)}
            </p>
          </section>
        ))}
      </div>
    </>
  );
}
