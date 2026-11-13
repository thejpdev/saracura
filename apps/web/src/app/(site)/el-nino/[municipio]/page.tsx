import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EnsoRegioes, anomaliaTexto } from "@/components/enso-visuals";
import { Kpi } from "@/components/kpi";
import { NotConfigured } from "@/components/not-configured";
import { getDisasters, getEnso, getMunicipality, isConfigured } from "@/lib/data";
import { IMPACTO_TEXTO, IMPACTO_UF, cidadeEmElNino, comparacao, episodiosElNino } from "@/lib/enso";
import { num } from "@/lib/format";
import { pageMeta } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/el-nino/[municipio]">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  if (!m) return { title: "El Niño" };
  return pageMeta({
    title: `${m.nome} (${m.uf}) em anos de El Niño`,
    description: `Desastres registrados em ${m.nome} (${m.uf}) nos anos de El Niño forte desde 1991 (como 1997–1998, 2015–2016 e 2023–2024) comparados com os outros anos, e o que o El Niño costuma trazer para a região.`,
    path: `/el-nino/${m.slug}`,
  });
}

export default function CidadeElNinoPage(props: PageProps<"/el-nino/[municipio]">) {
  return (
    <main className="sr-page">
      <Suspense fallback={<p className="sr-muted">Carregando o histórico…</p>}>
        <Cidade params={props.params} />
      </Suspense>
    </main>
  );
}

const fmtTaxa = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Tudo calculado sobre leituras em cache (histórico do Atlas e série do ONI): nada novo no banco por visita. */
async function Cidade({ params }: Pick<PageProps<"/el-nino/[municipio]">, "params">) {
  const { municipio } = await params;
  if (!isConfigured()) return <NotConfigured />;
  const m = await getMunicipality(municipio);
  if (!m) notFound();
  const [h, serie] = await Promise.all([getDisasters(m.ibge_code), getEnso()]);
  const c = cidadeEmElNino(h, episodiosElNino(serie));
  const impacto = IMPACTO_UF[m.uf];

  return (
    <>
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href="/el-nino">El Niño</Link> › <Link href={`/${m.slug}`}>{m.nome}</Link>
          </p>
          <h1>
            {m.nome} <span className="sr-muted">{m.uf}</span> em anos de El Niño
          </h1>
          {impacto && <p className="sr-lead">{IMPACTO_TEXTO[impacto]}</p>}
        </div>
      </header>

      {!c ? (
        <p className="sr-empty">
          Não há desastres de {m.nome} no Atlas Digital de Desastres (Ministério da Integração) para comparar.
        </p>
      ) : (
        <>
          <section className="sr-kpis" aria-label="Comparação">
            {(["chuva", "seca"] as const).map((g) => {
              const t = c.taxa[g];
              return (
                <Kpi
                  key={g}
                  label={g === "chuva" ? "Enchente, enxurrada e deslizamento" : "Estiagem e seca"}
                  value={comparacao(t.forte, t.outros)}
                  note={`${fmtTaxa(t.forte)} registros por ano com El Niño forte · ${fmtTaxa(t.outros)} nos outros anos`}
                />
              );
            })}
          </section>

          <section className="sr-card" aria-labelledby="episodios">
            <h2 id="episodios">Nos episódios fortes</h2>
            <ul className="sr-enso-cidade-eps">
              {c.episodios.map((e) => (
                <li key={e.inicio}>
                  <strong>{e.rotulo}</strong> <span className="sr-muted">pico {anomaliaTexto(e.pico)}</span>
                  <span className="sr-block">
                    {e.chuva + e.seca === 0
                      ? "Nenhum registro de desastre ligado a chuva ou seca."
                      : `Registros: ${[
                          e.chuva ? `${num(e.chuva)} de enchente, enxurrada ou deslizamento` : null,
                          e.seca ? `${num(e.seca)} de estiagem ou seca` : null,
                        ]
                          .filter(Boolean)
                          .join("; ")}`}
                    {e.mortos > 0 && ` · ${num(e.mortos)} ${e.mortos === 1 ? "morte" : "mortes"}`}
                    {e.desabrigados > 0 && ` · ${num(e.desabrigados)} desabrigados`}
                  </span>
                </li>
              ))}
            </ul>
            <p className="sr-small sr-muted">
              Registros do Atlas Digital de Desastres no Brasil (Ministério da Integração), de {c.desde} a {c.ate}, do início
              de cada episódio até 3 meses depois do fim. Os anos de El Niño forte somam {num(c.meses_forte)} meses desse
              período. Um registro depende de o município ter pedido reconhecimento: compare com cuidado.
            </p>
          </section>
        </>
      )}

      <section className="sr-card" aria-labelledby="regiao">
        <h2 id="regiao">O padrão no Brasil</h2>
        <EnsoRegioes destaque={m.uf} />
      </section>

      <p className="sr-small">
        <Link href="/el-nino">Intensidade do El Niño agora</Link> · <Link href={`/${m.slug}`}>Situação de {m.nome}</Link> ·{" "}
        <Link href={`/${m.slug}/kit`}>Kit 72 horas</Link>
      </p>
    </>
  );
}
