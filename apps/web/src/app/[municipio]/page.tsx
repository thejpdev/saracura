import { GRADE_LABEL, RISK_GRADES, maxLevel } from "@saracura/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import { NotConfigured } from "@/components/not-configured";
import { getMunicipality, getSnapshot, isConfigured } from "@/lib/data";

const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR"));
const mm = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString("pt-BR")} mm`);

export async function generateMetadata({ params }: PageProps<"/[municipio]">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  return { title: m ? `${m.nome} (${m.uf})` : "Município" };
}

export default function MunicipalityPage(props: PageProps<"/[municipio]">) {
  return (
    <main className="sr-page">
      <Suspense fallback={<p className="sr-muted">Carregando a situação do município…</p>}>
        <MunicipalityStatus params={props.params} />
      </Suspense>
    </main>
  );
}

async function MunicipalityStatus({ params }: Pick<PageProps<"/[municipio]">, "params">) {
  const { municipio } = await params;
  if (!isConfigured()) return <NotConfigured />;
  const m = await getMunicipality(municipio);
  if (!m) notFound();
  const s = await getSnapshot(m.ibge_code);
  if (!s) return <NotConfigured />;

  const level = maxLevel(s.avisos_ativos.map((a) => a.severidade));

  return (
    <>
      <header className="sr-mun-header">
        <div>
          <h1>
            {m.nome} <span className="sr-muted">{m.uf}</span>
          </h1>
          <p className="sr-muted">
            Situação pública · gerado <Freshness ts={s.gerado_em} />
          </p>
        </div>
        <LevelBadge level={level} />
      </header>

      <section className="sr-kpis" aria-label="Resumo">
        <Kpi label="Áreas de risco mapeadas" value={num(s.areas.total)} />
        <Kpi label="Pessoas nessas áreas" value={num(s.areas.pessoas)} />
        <Kpi
          label="Áreas sob aviso agora"
          value={num(s.sob_aviso.areas)}
          note={s.sob_aviso.pessoas ? `${num(s.sob_aviso.pessoas)} pessoas` : undefined}
        />
        <Kpi label="Maior chuva em 24 h" value={mm(s.chuva.max_24h)} note={`72 h: ${mm(s.chuva.max_72h)}`} />
      </section>

      <div className="sr-grid-2">
        <section className="sr-card" aria-labelledby="avisos">
          <h2 id="avisos">Avisos em vigor</h2>
          {s.avisos_ativos.length === 0 ? (
            <p className="sr-muted">Nenhum aviso meteorológico vigente para o município.</p>
          ) : (
            <ul className="sr-list">
              {s.avisos_ativos.map((a) => (
                <li key={a.id}>
                  <LevelBadge level={a.severidade} /> <strong>{a.evento ?? "Aviso"}</strong>
                  <span className="sr-muted">
                    {" "}
                    · {a.provedor.toUpperCase()} · desde <Freshness ts={a.inicio} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="sr-card" aria-labelledby="grau">
          <h2 id="grau">Setores por grau de risco</h2>
          {s.areas.total === 0 ? (
            <p className="sr-muted">A setorização deste município ainda não foi importada.</p>
          ) : (
            <>
              <dl className="sr-dl">
                {RISK_GRADES.toReversed().map((g) => (
                  <div key={g}>
                    <dt>{GRADE_LABEL[g]}</dt>
                    <dd>{num(s.areas.por_grau[g] ?? 0)}</dd>
                  </div>
                ))}
              </dl>
              <p className="sr-muted sr-small">
                Fonte: Serviço Geológico do Brasil (SGB), setorização de {year(s.areas.setorizacao_antiga)}
                {s.areas.setorizacao_recente !== s.areas.setorizacao_antiga
                  ? ` a ${year(s.areas.setorizacao_recente)}`
                  : ""}
                .
              </p>
            </>
          )}
        </section>
      </div>

      <section className="sr-card" aria-labelledby="fontes">
        <h2 id="fontes">De onde vêm os dados</h2>
        <ul className="sr-sources">
          {s.frescor.map((f) => (
            <li key={f.fonte}>
              <span className={`sr-dot sr-dot-${f.saude}`} aria-hidden="true" />
              <span>{f.provedor.toUpperCase()}</span>
              <span className="sr-muted">
                {f.saude === "sem_dados" ? "ainda sem coleta" : <Freshness ts={f.dado_mais_recente} prefix="dado" />}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <p className="sr-small sr-muted">
        Informação de apoio. Em emergência, siga as orientações da Defesa Civil (199) e do Corpo de Bombeiros (193).{" "}
        <Link href={`/sala?m=${m.slug}`}>Ver no mapa</Link>
      </p>
    </>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="sr-kpi">
      <span className="sr-kpi-label">{label}</span>
      <span className="sr-kpi-value">{value}</span>
      {note && <span className="sr-kpi-note">{note}</span>}
    </div>
  );
}

function year(d: string | null) {
  return d ? d.slice(0, 4) : "data desconhecida";
}
