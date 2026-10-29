import { LEVEL_HINT } from "@saracura/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { DataTable } from "@/components/data-table";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { LevelLegend } from "@/components/level-legend";
import { MunicipalitySearch } from "@/components/municipality-search";
import { NotConfigured } from "@/components/not-configured";
import { getUfOverview, isConfigured } from "@/lib/data";
import { compact, mm, num, pct } from "@/lib/format";
import { FILTRO_NIVEL, NIVEL_ORDEM, celulas } from "@/lib/table";
import { UF_NOME } from "@/lib/uf";
import { absUrl, pageMeta } from "@/lib/site";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";

export async function generateMetadata({ params }: PageProps<"/estado/[uf]">) {
  const { uf } = await params;
  const nome = UF_NOME[uf.toUpperCase()];
  if (!nome) return { title: "Estado" };
  return pageMeta({
    title: `${nome} (${uf.toUpperCase()}): municípios com áreas de risco`,
    description: `Municípios de ${nome} com áreas de risco, chuva e avisos, do mais grave para o menos grave.`,
    path: `/estado/${uf.toLowerCase()}`,
  });
}

export default function EstadoPage(props: PageProps<"/estado/[uf]">) {
  return (
    <main className="sr-page">
      <Suspense fallback={<p className="sr-muted">Carregando a situação do estado…</p>}>
        <Estado params={props.params} />
      </Suspense>
    </main>
  );
}

async function Estado({ params }: Pick<PageProps<"/estado/[uf]">, "params">) {
  const { uf: raw } = await params;
  const uf = raw.toUpperCase();
  if (!UF_NOME[uf]) notFound();
  if (!isConfigured()) return <NotConfigured />;
  const o = await getUfOverview(uf);
  if (!o) notFound();
  const t = o.totais;
  const nivel = o.municipios[0]?.nivel ?? "normal";
  const semSetor = t.municipios - t.municipios_com_setor;

  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          ["Brasil agora", absUrl("/")],
          [UF_NOME[uf], absUrl(`/estado/${uf.toLowerCase()}`)],
        ])}
      />
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href="/">Brasil agora</Link> › {uf}
          </p>
          <h1>
            {UF_NOME[uf]} <span className="sr-muted">{uf}</span>
          </h1>
          <p className="sr-muted">
            {t.populacao ? `${num(t.populacao)} habitantes (Censo 2022) · ` : ""}atualizado <Freshness ts={o.gerado_em} />
          </p>
        </div>
        <MunicipalitySearch placeholder={`Buscar município de ${UF_NOME[uf]}`} />
      </header>

      <section className={`sr-status sr-status-${nivel}`} aria-label="Situação agora">
        <div>
          <LevelBadge level={nivel} />
          <p className="sr-status-hint">{LEVEL_HINT[nivel]}</p>
        </div>
        <ul className="sr-reasons">
          <li>
            {t.municipios_em_nivel
              ? `${num(t.municipios_em_nivel)} de ${num(t.municipios_com_setor)} municípios com setores de risco estão em atenção ou acima.`
              : `Nenhum dos ${num(t.municipios_com_setor)} municípios com setores de risco está em atenção agora.`}
          </li>
          <li>
            {t.avisos
              ? `${num(t.avisos)} ${t.avisos === 1 ? "aviso do INMET cobre" : "avisos do INMET cobrem"} municípios do estado.`
              : "Nenhum aviso do INMET em vigor no estado."}
          </li>
        </ul>
      </section>

      <section className="sr-kpis" aria-label="Resumo">
        <Kpi
          label="Municípios em atenção ou acima"
          value={num(t.municipios_em_nivel)}
          note={`de ${num(t.municipios_com_setor)} com setores mapeados`}
        />
        <Kpi
          label="Pessoas em setores em atenção ou acima"
          value={compact(t.pessoas_em_nivel)}
          note={`${num(t.setores_em_nivel)} setores`}
        />
        <Kpi
          label="Pessoas em setores de risco"
          value={compact(t.pessoas)}
          note={pct(t.pessoas, t.populacao) ? `${pct(t.pessoas, t.populacao)} da população do estado` : undefined}
        />
        <Kpi label="Setores de risco mapeados" value={num(t.setores)} note="grau alto e muito alto (SGB)" />
      </section>

      <section className="sr-card" aria-labelledby="municipios">
        <h2 id="municipios">Municípios com setores de risco</h2>
        <p className="sr-muted sr-small">
          Do mais grave para o menos grave. Clique num título de coluna para ordenar.
          {semSetor > 0 &&
            ` Os outros ${num(semSetor)} municípios do estado não têm setores no mapeamento do SGB; busque qualquer um deles acima.`}
        </p>
        <DataTable
          rotulo={`Municípios de ${UF_NOME[uf]} com setores de risco`}
          busca="Buscar município"
          filtros={[FILTRO_NIVEL]}
          pagina={25}
          colunas={[
            { label: "Município" },
            { label: "Nível", desc: true },
            { label: "Setores em atenção", num: true },
            { label: "Pessoas em setores", num: true },
            { label: "Chuva 72 h", num: true },
          ]}
          linhas={o.municipios.map((m) => ({
            id: m.ibge,
            texto: m.nome,
            tags: { nivel: m.nivel },
            sort: [m.nome, NIVEL_ORDEM[m.nivel], m.setores_em_nivel, m.pessoas, m.chuva_72h],
            cells: celulas(
              <Link key="n" href={`/${m.slug}`}>
                {m.nome}
              </Link>,
              <LevelBadge key="l" level={m.nivel} />,
              <>
                {num(m.setores_em_nivel)} <span className="sr-muted">de {num(m.setores)}</span>
              </>,
              <>
                {num(m.pessoas)}
                {pct(m.pessoas, m.populacao) && <span className="sr-muted"> · {pct(m.pessoas, m.populacao)}</span>}
              </>,
              m.chuva_72h == null ? <span className="sr-muted">sem estação</span> : mm(m.chuva_72h),
            ),
          }))}
        />
      </section>

      <LevelLegend />
    </>
  );
}
