import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BrazilMap } from "@/components/brazil-map";
import { Freshness } from "@/components/freshness";
import { DataTable } from "@/components/data-table";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { LevelLegend } from "@/components/level-legend";
import { LiveFeed } from "@/components/live-feed";
import { MunicipalitySearch } from "@/components/municipality-search";
import { NotConfigured } from "@/components/not-configured";
import { SourceList } from "@/components/source-list";
import { RiskTypeBars } from "@/components/risk-type-bars";
import { getNationalBreakdown, getNationalOverview, getRecentEvents, isConfigured } from "@/lib/data";
import { compact, dateTime, mm, num, pct } from "@/lib/format";
import { FILTRO_NIVEL, NIVEL_ORDEM, celulas } from "@/lib/table";
import { UF_NOME, UF_REGIAO } from "@/lib/uf";
import type { NationalBreakdown, PublicEvent } from "@/lib/types";
import { pageMeta } from "@/lib/site";

const TITULO = "Saracura: chuva, avisos e áreas de risco por município";
export const metadata: Metadata = {
  ...pageMeta({
    title: TITULO,
    description:
      "Chuva medida pelo CEMADEN e pela ANA, avisos do INMET e setores de risco do Serviço Geológico do Brasil, cruzados em cada município: onde há gente em área de risco e quanta chuva caiu ali.",
    path: "/",
  }),
  title: { absolute: TITULO },
};

export default function Home() {
  return (
    <main className="sr-page">
      <section className="sr-hero">
        <p className="sr-eyebrow">Brasil agora</p>
        <h1>Chuva, avisos e áreas de risco de cada município, num só lugar.</h1>
        <p className="sr-lead">
          Cruzamos os pluviômetros do CEMADEN e da ANA e os avisos do INMET com os setores de risco do Serviço Geológico
          do Brasil. Você vê onde tem gente em perigo agora e de onde vem cada número.
        </p>
        <MunicipalitySearch tamanho="grande" placeholder="Digite seu município, ex.: Petrópolis" />
      </section>

      <Suspense fallback={<p className="sr-muted">Carregando a situação do país…</p>}>
        <Overview />
      </Suspense>

      <section className="sr-cta" aria-labelledby="cta">
        <div>
          <h2 id="cta">Trabalha na Defesa Civil ou numa empresa com operação exposta à chuva?</h2>
          <p className="sr-muted">
            O painel completo transforma estes dados em ação: limiares da sua Defesa Civil, aviso por e-mail,
            ocorrência com o plano de contingência e registro de cada passo da equipe.
          </p>
        </div>
        <div className="sr-cta-actions">
          <Link href="/para-prefeituras" className="sr-button">
            Para prefeituras
          </Link>
          <Link href="/para-empresas" className="sr-button sr-button-ghost">
            Para empresas
          </Link>
          <Link href="/contato" className="sr-button sr-button-ghost">
            Fale com a gente
          </Link>
          <Link href="/entrar" className="sr-button sr-button-ghost">
            Já sou cliente: entrar
          </Link>
        </div>
      </section>
    </main>
  );
}

async function Overview() {
  if (!isConfigured()) return <NotConfigured />;
  let o;
  let d: NationalBreakdown | null = null;
  let eventos: PublicEvent[] = [];
  try {
    [o, d, eventos] = await Promise.all([
      getNationalOverview(),
      getNationalBreakdown().catch(() => null),
      getRecentEvents(8),
    ]);
  } catch (e) {
    console.error(e);
    return (
      // data-saracura-falha: a borda (infra/cloudflare/proxy.js) não guarda esta página e mostra a última boa
      <p className="sr-empty" role="alert" data-saracura-falha>
        Não foi possível carregar a situação do país agora. Recarregue a página em alguns segundos.
      </p>
    );
  }
  if (!o) {
    return (
      <p className="sr-empty" role="status" data-saracura-falha>
        Os números do país estão sendo atualizados. Recarregue a página em alguns segundos.
      </p>
    );
  }
  const t = o.totais;

  return (
    <>
      <section className="sr-kpis" aria-label="Resumo nacional">
        <Kpi
          label="Municípios em atenção ou acima"
          value={num(t.municipios_em_nivel)}
          note={`de ${num(t.municipios_com_setor)} com setores de risco mapeados`}
        />
        <Kpi
          label="Pessoas em setores em atenção ou acima"
          value={compact(t.pessoas_em_nivel)}
          note={`${num(t.setores_em_nivel)} setores`}
        />
        <Kpi
          label="Avisos do INMET em vigor"
          value={num(t.avisos_vigentes)}
          note={t.avisos_vigentes ? `cobrem ${num(t.municipios_sob_aviso)} municípios` : "nenhum aviso agora"}
        />
        <Kpi
          label="Pessoas em setores de risco no país"
          value={compact(t.pessoas_em_setores)}
          note={`${num(t.setores)} setores alto e muito alto`}
        />
      </section>

      <div className="sr-home-live">
        <section className="sr-card sr-map-card" aria-labelledby="mapa-brasil">
          <div className="sr-row">
            <h2 id="mapa-brasil">Mapa do Brasil</h2>
            <p className="sr-muted sr-small">
              Atualizado <Freshness ts={o.gerado_em} /> · cada ponto é um município com setor de risco
            </p>
          </div>
          <BrazilMap pontos={o.pontos} />
          <LevelLegend />
        </section>
        <section className="sr-card sr-feed-card" aria-labelledby="agora">
          <div className="sr-row">
            <h2 id="agora">
              <span className="sr-live-dot" aria-hidden="true" /> Acontecendo agora
            </h2>
            <Link href="/agora" className="sr-small">
              Ver tudo
            </Link>
          </div>
          <LiveFeed initial={eventos} fit />
        </section>
      </div>

      {d && (
        <section className="sr-card" aria-labelledby="estados">
          <div className="sr-row">
            <h2 id="estados">Por estado</h2>
            <p className="sr-muted sr-small">
              Clique no nome para ver o estado, ou num título de coluna para ordenar.
            </p>
          </div>
          <DataTable
            rotulo="Situação por estado"
            busca="Buscar estado"
            filtros={[
              FILTRO_NIVEL,
              {
                id: "regiao",
                label: "Todas as regiões",
                opcoes: ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"].map((r) => ({ value: r, label: r })),
              },
            ]}
            pagina={10}
            colunas={[
              { label: "Estado" },
              { label: "Nível", desc: true },
              { label: "Municípios em atenção ou acima", num: true },
              { label: "Pessoas em setores em atenção", num: true },
              { label: "Pessoas em áreas de risco", num: true },
            ]}
            linhas={d.por_uf.map((u) => {
              const parte = u.municipios_com_setor ? u.municipios_em_nivel / u.municipios_com_setor : 0;
              return {
                id: u.uf,
                texto: `${u.uf} ${UF_NOME[u.uf] ?? ""}`,
                tags: { nivel: u.nivel, regiao: UF_REGIAO[u.uf] ?? "" },
                sort: [UF_NOME[u.uf] ?? u.uf, NIVEL_ORDEM[u.nivel], parte, u.pessoas_em_nivel, u.pessoas],
                cells: celulas(
                  <Link key="uf" href={`/estado/${u.uf.toLowerCase()}`}>
                    {UF_NOME[u.uf] ?? u.uf} <span className="sr-muted">{u.uf}</span>
                  </Link>,
                  <LevelBadge key="nivel" level={u.nivel} />,
                  <span key="mun">
                    {num(u.municipios_em_nivel)} <span className="sr-muted">de {num(u.municipios_com_setor)}</span>
                    <span className={`sr-cell-bar is-${u.nivel}`} aria-hidden="true">
                      <span style={{ width: `${u.municipios_em_nivel ? Math.max(4, 100 * parte) : 0}%` }} />
                    </span>
                  </span>,
                  u.pessoas_em_nivel ? num(u.pessoas_em_nivel) : <span key="p" className="sr-muted">—</span>,
                  compact(u.pessoas),
                ),
              };
            })}
          />
        </section>
      )}

      <div className="sr-grid-2">
        <section className="sr-card" aria-labelledby="ranking">
          <h2 id="ranking">Onde a situação pede atenção</h2>
          <p className="sr-muted sr-small">Municípios com setores em atenção ou acima, do mais grave para o menos grave.</p>
          {o.ranking.length === 0 ? (
            <p className="sr-empty">Nenhum município com setor em atenção agora.</p>
          ) : (
            <ol className="sr-rank">
              {o.ranking.map((r) => (
                <li key={r.ibge}>
                  <Link href={`/${r.slug}`}>
                    <span className="sr-rank-name">
                      {r.nome} <span className="sr-muted">{r.uf}</span>
                    </span>
                    <LevelBadge level={r.nivel} />
                    <span className="sr-rank-meta">
                      {num(r.pessoas_em_nivel)} pessoas em {num(r.setores_em_nivel)}{" "}
                      {r.setores_em_nivel === 1 ? "setor" : "setores"} · 72 h: {mm(r.chuva_72h)}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="sr-card" aria-labelledby="chuva">
          <h2 id="chuva">Onde mais choveu em 24 h</h2>
          <p className="sr-muted sr-small">Maior acumulado medido por um pluviômetro do município.</p>
          {o.mais_chuva.length === 0 ? (
            <p className="sr-empty">Sem chuva medida nas últimas horas.</p>
          ) : (
            <ol className="sr-rank">
              {o.mais_chuva.map((r) => (
                <li key={r.ibge}>
                  <Link href={`/${r.slug}`}>
                    <span className="sr-rank-name">
                      {r.nome} <span className="sr-muted">{r.uf}</span>
                    </span>
                    <span className="sr-rank-value">{mm(r.chuva_24h)}</span>
                    <span className="sr-rank-meta">
                      1 h: {mm(r.chuva_1h)} · 72 h: {mm(r.chuva_72h)}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="sr-grid-2">
        <section className="sr-card" aria-labelledby="avisos">
          <h2 id="avisos">Avisos meteorológicos em vigor</h2>
          {o.avisos.length === 0 ? (
            <p className="sr-muted">Nenhum aviso do INMET em vigor agora.</p>
          ) : (
            <ul className="sr-list">
              {o.avisos.map((a) => (
                <li key={a.id}>
                  <LevelBadge level={a.severidade} /> <strong>{a.evento ?? "Aviso"}</strong>
                  <span className="sr-muted">
                    {" "}
                    · {num(a.municipios)} municípios · até {dateTime(a.fim)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {d ? (
          <section className="sr-card" aria-labelledby="tipos">
            <h2 id="tipos">Tipos de risco no Brasil</h2>
            <p className="sr-muted sr-small">Pessoas morando em setores de risco alto e muito alto, por tipo.</p>
            <RiskTypeBars data={d.por_tipologia} limit={6} />
          </section>
        ) : null}
      </div>

      <section className="sr-card" aria-labelledby="fontes">
        <h2 id="fontes">De onde vêm os dados</h2>
        {d && (
          <ul className="sr-coverage">
            <li>
              <strong>{num(d.cobertura.estacoes_com_dado_3h)}</strong> de {num(d.cobertura.estacoes)} pluviômetros
              mandaram dado nas últimas 3 h
            </li>
            <li>
              <strong>{pct(d.cobertura.setores_com_estacao, d.cobertura.setores)}</strong> dos setores de risco têm uma
              estação a até 10 km
            </li>
            {d.cobertura.estacoes_em_verificacao > 0 && (
              <li>
                <strong>{num(d.cobertura.estacoes_em_verificacao)}</strong>{" "}
                {d.cobertura.estacoes_em_verificacao === 1 ? "estação com valor" : "estações com valor"} em verificação,
                fora do cálculo
              </li>
            )}
          </ul>
        )}
        <SourceList frescor={o.frescor} />
      </section>
    </>
  );
}
