import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { NotConfigured } from "@/components/not-configured";
import { SOURCE_LABEL } from "@/components/source-list";
import { getSourcesStatus, getSystemStatus, isConfigured } from "@/lib/data";
import type { SystemStatus } from "@/lib/types";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Status da coleta",
  description: "Se o Saracura está coletando os dados públicos agora e quando foi a última coleta.",
  path: "/status",
});

const SITUACAO: Record<SystemStatus["situacao"], { titulo: string; texto: string }> = {
  ok: { titulo: "Coleta funcionando", texto: "Os dados de chuva, rios e avisos estão chegando no tempo esperado." },
  fonte_atrasada: {
    titulo: "Coleta funcionando, com fonte atrasada",
    texto: "A coleta está no ar, mas uma fonte pública está atrasada. As páginas mostram a idade do dado ao lado do número.",
  },
  coleta_atrasada: {
    titulo: "Coleta atrasada",
    texto: "Nenhuma fonte de tempo real foi coletada com sucesso nos últimos 30 minutos. Os números nas páginas podem estar desatualizados.",
  },
  banco_cheio: {
    titulo: "Coleta funcionando, banco perto do limite",
    texto: "A coleta está no ar, mas o banco de dados passou de 80% do espaço do plano. A equipe já foi avisada.",
  },
  worker_parado: {
    titulo: "Coleta parada",
    texto: "O processo que coleta os dados não dá sinal há mais de 10 minutos. Os números nas páginas podem estar desatualizados.",
  },
};

export default function StatusPage() {
  return (
    <main className="sr-page">
      <header>
        <p className="sr-eyebrow">Transparência</p>
        <h1>Status da coleta</h1>
        <p className="sr-lead">
          O Saracura coleta os dados públicos de chuva, rios e avisos a cada poucos minutos. Esta página diz se a coleta
          está funcionando agora.
        </p>
      </header>
      <Suspense fallback={<p className="sr-muted">Carregando…</p>}>
        <Status />
      </Suspense>
      <p className="sr-small sr-muted">
        Detalhes de cada fonte em <Link href="/fontes">saúde das fontes</Link>.
      </p>
    </main>
  );
}

async function Status() {
  await connection(); // sempre o estado de agora, nunca uma página gerada antes
  if (!isConfigured()) return <NotConfigured />;
  const [s, fontes] = await Promise.all([getSystemStatus(), getSourcesStatus()]);
  if (!s) return <p className="sr-empty">Não foi possível ler o status agora. Tente de novo em alguns minutos.</p>;
  const sit = SITUACAO[s.situacao];
  const nome = new Map(fontes.map((f) => [f.fonte, SOURCE_LABEL[f.provedor] ?? f.nome]));
  return (
    <section className="sr-card sr-coleta">
      <p className={`sr-source-summary sr-source-summary-${s.situacao === "ok" ? "ok" : "atrasada"}`} role="status">
        <span className={`sr-dot sr-dot-${s.situacao === "ok" ? "ok" : "atrasada"}`} aria-hidden="true" />
        <strong>{sit.titulo}</strong>
        <span className="sr-muted">{sit.texto}</span>
      </p>
      <dl className="sr-source-stats">
        <div>
          <dt>Último sinal da coleta</dt>
          <dd>{s.worker_batida ? <Freshness ts={s.worker_batida} /> : "nenhum"}</dd>
        </div>
        <div>
          <dt>Última coleta com sucesso</dt>
          <dd>{s.ultima_coleta_ok ? <Freshness ts={s.ultima_coleta_ok} /> : "nenhuma"}</dd>
        </div>
        <div>
          <dt>Fontes em dia</dt>
          <dd>
            {s.fontes_em_dia} de {s.fontes}
          </dd>
        </div>
        <div>
          <dt>No ar desde</dt>
          <dd>{s.worker_desde ? <Freshness ts={s.worker_desde} /> : "—"}</dd>
        </div>
      </dl>
      {s.fontes_atrasadas.length > 0 && (
        <p className="sr-small">
          Atrasadas: {s.fontes_atrasadas.map((f) => nome.get(f) ?? f).join(", ")}.
        </p>
      )}
    </section>
  );
}
