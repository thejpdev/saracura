import { LEVEL_HINT, RAIN_THRESHOLDS, compareLevels, type AlertLevel } from "@saracura/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AreaExplorer } from "@/components/area-explorer";
import { CopyLink } from "@/components/copy-link";
import { DataTable } from "@/components/data-table";
import { DisasterHistory } from "@/components/disaster-history";
import { celulas } from "@/lib/table";
import { Freshness } from "@/components/freshness";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { LevelLegend } from "@/components/level-legend";
import { NotConfigured } from "@/components/not-configured";
import { RainSection } from "@/components/rain-section";
import { ReceberAlertas } from "@/components/receber-alertas";
import { RiskTypeBars } from "@/components/risk-type-bars";
import { RiverForecastSection } from "@/components/river-section";
import { SourceList } from "@/components/source-list";
import { getAreaFeatures, getMunicipality, getMunicipalityStations, getSnapshot, isConfigured } from "@/lib/data";
import { avisosUnicos, compact, dateTime, mm, num, pct, year } from "@/lib/format";
import type { Snapshot, StationNow } from "@/lib/types";
import { absUrl, pageMeta } from "@/lib/site";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { UF_NOME } from "@/lib/uf";

export async function generateMetadata({ params }: PageProps<"/[municipio]">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  if (!m) return { title: "Município" };
  return pageMeta({
    title: `${m.nome} (${m.uf}): chuva, avisos e áreas de risco`,
    description: `Situação de ${m.nome} (${m.uf}) agora: chuva medida nas estações próximas, avisos do INMET e setores de risco do Serviço Geológico do Brasil, com as pessoas expostas em cada um. Atualizado a cada coleta.`,
    path: `/${m.slug}`,
  });
}

export default function MunicipalityPage(props: PageProps<"/[municipio]">) {
  return (
    <main className="sr-page">
      <Suspense fallback={<p className="sr-muted">Carregando a situação do município…</p>}>
        <MunicipalityStatus params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function MunicipalityStatus({ params, searchParams }: Pick<PageProps<"/[municipio]">, "params" | "searchParams">) {
  const { municipio } = await params;
  const { setor, chuva } = await searchParams;
  if (!isConfigured()) return <NotConfigured />;
  const m = await getMunicipality(municipio);
  if (!m) notFound();
  const [s, areas, stations] = await Promise.all([
    getSnapshot(m.ibge_code),
    getAreaFeatures(m.ibge_code),
    getMunicipalityStations(m.ibge_code),
  ]);
  if (!s) return <NotConfigured />;
  const avisos = avisosUnicos(s.avisos_ativos);

  const level: AlertLevel = s.nivel ?? "normal";
  const emNivel = s.em_nivel ?? s.sob_aviso;
  const populacao = s.municipio?.populacao ?? m.populacao_2022;
  const setores = areas?.features.length ?? 0;
  const oldest = year(s.areas.setorizacao_antiga);
  const newest = year(s.areas.setorizacao_recente);

  const url = absUrl(`/${m.slug}`);
  return (
    <>
      <JsonLd
        data={[
          breadcrumbLd([
            ["Brasil agora", absUrl("/")],
            [UF_NOME[m.uf] ?? m.uf, absUrl(`/estado/${m.uf.toLowerCase()}`)],
            [m.nome, url],
          ]),
          {
            "@context": "https://schema.org",
            "@type": "WebPage",
            url,
            name: `${m.nome} (${m.uf}): chuva, avisos e áreas de risco`,
            inLanguage: "pt-BR",
            dateModified: s.gerado_em,
            isPartOf: { "@id": absUrl("/#site") },
            about: {
              "@type": "City",
              name: m.nome,
              identifier: { "@type": "PropertyValue", propertyID: "Código IBGE", value: m.ibge_code },
              containedInPlace: { "@type": "State", name: UF_NOME[m.uf] ?? m.uf },
            },
          },
        ]}
      />
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href="/">Brasil agora</Link> › <Link href={`/estado/${m.uf.toLowerCase()}`}>{m.uf}</Link>
          </p>
          <h1>
            {m.nome} <span className="sr-muted">{m.uf}</span>
          </h1>
          <p className="sr-muted">
            {populacao ? `${num(populacao)} habitantes (Censo 2022) · ` : ""}atualizado <Freshness ts={s.gerado_em} />
          </p>
        </div>
        <div className="sr-actions">
          <ReceberAlertas ibge={m.ibge_code} nome={m.nome} />
          {setores > 0 && (
            <a href="#mapa" className="sr-button sr-button-ghost">
              Ver no mapa
            </a>
          )}
          <Link href={`/${m.slug}/kit`} className="sr-button sr-button-ghost">
            Kit 72 horas
          </Link>
          <Link href={`/el-nino/${m.slug}`} className="sr-button sr-button-ghost">
            {m.nome} e o El Niño
          </Link>
          <CopyLink />
        </div>
      </header>

      <section className={`sr-status sr-status-${level}`} aria-labelledby="status">
        <div>
          <h2 id="status" className="sr-visually-hidden">
            Situação agora
          </h2>
          <LevelBadge level={level} />
          <p className="sr-status-hint">{LEVEL_HINT[level]}</p>
        </div>
        <ul className="sr-reasons">
          {reasons(s, avisos, stations).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>

      <section className="sr-kpis" aria-label="Resumo">
        <Kpi
          label="Setores de risco mapeados"
          value={num(s.areas.total)}
          note={s.areas.total ? "grau alto e muito alto (SGB)" : "nenhum no mapeamento do SGB"}
        />
        <Kpi
          label="Pessoas nesses setores"
          value={compact(s.areas.pessoas)}
          note={pct(s.areas.pessoas, populacao) ? `${pct(s.areas.pessoas, populacao)} da população` : undefined}
        />
        <Kpi
          label="Setores em atenção ou acima"
          value={num(emNivel.areas)}
          note={emNivel.areas ? `${num(emNivel.pessoas)} pessoas` : "nenhum agora"}
        />
        <Kpi
          label="Maior chuva em 24 h"
          value={mm(s.chuva.max_24h)}
          note={
            s.chuva.estacoes === 0
              ? s.chuva.estacoes_cadastradas
                ? "estações sem dado recente"
                : "sem pluviômetro no município"
              : `72 h: ${mm(s.chuva.max_72h)} · ${num(s.chuva.estacoes)} ${s.chuva.estacoes === 1 ? "estação" : "estações"}`
          }
        />
      </section>

      <RainSection alvo={{ ibge: m.ibge_code }} periodo={chuva} href={`/${m.slug}`} nome={m.nome} />

      <RiverForecastSection ibge={m.ibge_code} temSetores={s.areas.total > 0} />

      {s.areas.total === 0 ? (
        <section className="sr-callout" aria-labelledby="sem-setor">
          <h2 id="sem-setor">Este município não tem setores no mapeamento federal</h2>
          <p>
            O Serviço Geológico do Brasil (SGB) ainda não setorizou {m.nome}, ou a cidade faz o próprio mapeamento (comum
            em capitais, como Rio, São Paulo e Belo Horizonte). Por isso não mostramos pessoas em área de risco aqui.
          </p>
          <p className="sr-muted">
            A chuva e os avisos abaixo continuam valendo. A Defesa Civil local pode cadastrar as próprias áreas no{" "}
            <Link href="/para-prefeituras">painel completo</Link>.
          </p>
        </section>
      ) : (
        oldest &&
        Number(oldest) < 2015 && (
          <p className="sr-note">
            Parte da setorização deste município é de {oldest}
            {newest && newest !== oldest ? ` (a mais recente é de ${newest})` : ""}. Setores antigos podem não refletir a
            ocupação atual.
          </p>
        )
      )}

      {areas && setores > 0 && (
        <section className="sr-card sr-map-card" id="mapa" aria-labelledby="setores">
          <div className="sr-row">
            <h2 id="setores">Mapa dos setores de risco</h2>
            <p className="sr-muted sr-small">
              {num(setores)} setores · cor pelo nível de agora
            </p>
          </div>
          <AreaExplorer areas={areas} variant="pagina" initialFocus={typeof setor === "string" ? setor : null} />
          <LevelLegend />
        </section>
      )}

      <div className="sr-grid-2">
        {s.areas.por_tipologia && s.areas.por_tipologia.length > 0 && (
          <section className="sr-card" aria-labelledby="tipos">
            <h2 id="tipos">Tipos de risco</h2>
            <p className="sr-muted sr-small">Pessoas morando em setores de cada tipo.</p>
            <RiskTypeBars data={s.areas.por_tipologia.map((t) => ({ tipologia: t.tipologia, setores: t.areas, pessoas: t.pessoas }))} />
            <p className="sr-muted sr-small">
              Setorização do SGB de {oldest ?? "data desconhecida"}
              {newest && newest !== oldest ? ` a ${newest}` : ""}.
            </p>
          </section>
        )}

        <section className="sr-card" aria-labelledby="avisos">
          <h2 id="avisos">Avisos em vigor</h2>
          {avisos.length === 0 ? (
            <p className="sr-muted">Nenhum aviso meteorológico vigente para o município.</p>
          ) : (
            <ul className="sr-list">
              {avisos.map((a) => (
                <li key={a.id}>
                  <LevelBadge level={a.severidade} /> <strong>{a.evento ?? "Aviso"}</strong>
                  <span className="sr-muted">
                    {" "}
                    · {a.provedor.toUpperCase()} · até {dateTime(a.fim)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="sr-card" aria-labelledby="estacoes">
        <h2 id="estacoes">Chuva nas estações do município</h2>
        {stations.length === 0 ? (
          <p className="sr-muted">Nenhum pluviômetro do CEMADEN ou da ANA cadastrado em {m.nome}.</p>
        ) : (
          <StationsTable rows={stations} />
        )}
      </section>

      <Suspense fallback={null}>
        <DisasterHistory ibge={m.ibge_code} nome={m.nome} />
      </Suspense>

      <section className="sr-card" aria-labelledby="fontes">
        <h2 id="fontes">De onde vêm os dados</h2>
        <SourceList frescor={s.frescor} />
      </section>

      {setores === 0 && <LevelLegend />}

      <p className="sr-small sr-muted">
        Informação de apoio, não substitui os alertas oficiais. Em emergência, siga a Defesa Civil (199) e o Corpo de
        Bombeiros (193).
      </p>
    </>
  );
}

/** Por que o município está neste nível, em frases curtas. */
function reasons(s: Snapshot, avisos: Snapshot["avisos_ativos"], stations: StationNow[]): string[] {
  const out: string[] = [];
  for (const a of avisos) out.push(`Aviso do ${a.provedor.toUpperCase()}: ${a.evento ?? "aviso"} até ${dateTime(a.fim)}.`);
  // Estação que define o nível pela chuva: a de nível mais alto; no empate, a de mais chuva em 72 h.
  const wettest = stations
    .filter((x) => !x.suspeita && (x.chuva_24h != null || x.chuva_72h != null))
    .sort((a, b) => compareLevels(b.nivel, a.nivel) || (b.chuva_72h ?? 0) - (a.chuva_72h ?? 0))[0];
  if (wettest && wettest.nivel !== "normal") {
    const t = RAIN_THRESHOLDS[wettest.nivel as Exclude<AlertLevel, "normal">];
    out.push(
      `Chuva de ${mm(wettest.chuva_72h)} em 72 h e ${mm(wettest.chuva_24h)} em 24 h na estação ${wettest.nome ?? wettest.codigo} (referência para este nível: ${t.h24} mm em 24 h ou ${t.h72} mm em 72 h).`,
    );
  }
  const em = s.em_nivel ?? s.sob_aviso;
  if (em.areas) out.push(`${num(em.areas)} setores de risco com ${num(em.pessoas)} pessoas estão em atenção ou acima.`);
  if (out.length === 0) {
    out.push(
      s.chuva.estacoes
        ? `Sem aviso em vigor e chuva abaixo das referências (maior em 72 h: ${mm(s.chuva.max_72h)}).`
        : "Sem aviso em vigor. Não há pluviômetro com dado recente no município.",
    );
  }
  // O INMET pode publicar dois avisos iguais (mesmo evento e fim, áreas que se sobrepõem): a frase sai uma vez só.
  return [...new Set(out)];
}

function StationsTable({ rows }: { rows: StationNow[] }) {
  return (
    <DataTable
      rotulo="Estações do município"
      busca={rows.length > 8 ? "Buscar estação" : undefined}
      pagina={12}
      colunas={[
        { label: "Estação" },
        { label: "1 h", num: true },
        { label: "24 h", num: true },
        { label: "72 h", num: true },
        { label: "Medido", desc: true },
      ]}
      linhas={rows.map((x) => {
        const v = (n: number | null) => (x.suspeita ? null : n);
        const emVerificacao = <span className="sr-muted sr-small">em verificação</span>;
        return {
          id: x.id,
          texto: `${x.nome ?? x.codigo} ${x.provedor}`,
          sort: [x.nome ?? x.codigo, v(x.chuva_1h), v(x.chuva_24h), v(x.chuva_72h), x.medido_em],
          cells: celulas(
            <>
              {x.nome ?? x.codigo} <span className="sr-muted sr-small">{x.provedor.toUpperCase()}</span>
              {x.nivel !== "normal" && (
                <>
                  {" "}
                  <LevelBadge level={x.nivel} />
                </>
              )}
              {x.suspeita && (
                <span className="sr-muted sr-small sr-block">Valor muito acima das estações vizinhas</span>
              )}
            </>,
            x.suspeita ? emVerificacao : mm(x.chuva_1h),
            x.suspeita ? emVerificacao : mm(x.chuva_24h),
            x.suspeita ? emVerificacao : mm(x.chuva_72h),
            <span key="m" className="sr-small">
              {x.medido_em ? <Freshness ts={x.medido_em} /> : <span className="sr-muted">sem dado recente</span>}
            </span>,
          ),
        };
      })}
    />
  );
}
