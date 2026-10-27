import Link from "next/link";
import { Suspense } from "react";
import { BrazilMap } from "@/components/brazil-map";
import { Freshness } from "@/components/freshness";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { LevelLegend } from "@/components/level-legend";
import { MunicipalitySearch } from "@/components/municipality-search";
import { NotConfigured } from "@/components/not-configured";
import { SourceList } from "@/components/source-list";
import { getNationalOverview, isConfigured } from "@/lib/data";
import { compact, dateTime, mm, num } from "@/lib/format";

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
            O painel completo transforma estes dados em ação: alertas por setor, plano de contingência, registro da
            ocorrência e relatório pronto para o S2iD.
          </p>
        </div>
        <div className="sr-cta-actions">
          <Link href="/para-prefeituras" className="sr-button">
            Conhecer o painel completo
          </Link>
          <Link href="/sala" className="sr-button sr-button-ghost">
            Abrir a sala de situação
          </Link>
        </div>
      </section>
    </main>
  );
}

async function Overview() {
  if (!isConfigured()) return <NotConfigured />;
  let o;
  try {
    o = await getNationalOverview();
  } catch (e) {
    console.error(e);
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar a situação do país agora. Recarregue a página em alguns segundos.
      </p>
    );
  }
  if (!o) return <NotConfigured />;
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
        <section className="sr-card" aria-labelledby="fontes">
          <h2 id="fontes">De onde vêm os dados</h2>
          <SourceList frescor={o.frescor} />
        </section>
      </div>
    </>
  );
}
