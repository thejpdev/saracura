import { GRADE_LABEL, LEVEL_HINT, RAIN_THRESHOLDS, compareLevels, type AlertLevel } from "@saracura/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyLink } from "@/components/copy-link";
import { Freshness } from "@/components/freshness";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { LevelLegend } from "@/components/level-legend";
import { NotConfigured } from "@/components/not-configured";
import { SourceList } from "@/components/source-list";
import { getMunicipality, getMunicipalityAreas, getMunicipalityStations, getSnapshot, isConfigured } from "@/lib/data";
import { compact, dateTime, mm, num, pct, year } from "@/lib/format";
import type { AreaRow, Snapshot, StationNow } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/[municipio]">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  return {
    title: m ? `${m.nome} (${m.uf})` : "Município",
    description: m ? `Chuva, avisos e áreas de risco de ${m.nome} (${m.uf}), atualizados a cada coleta.` : undefined,
  };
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
  const [s, areas, stations] = await Promise.all([
    getSnapshot(m.ibge_code),
    getMunicipalityAreas(m.ibge_code),
    getMunicipalityStations(m.ibge_code),
  ]);
  if (!s) return <NotConfigured />;

  const level: AlertLevel = s.nivel ?? "normal";
  const emNivel = s.em_nivel ?? s.sob_aviso;
  const populacao = s.municipio?.populacao ?? m.populacao_2022;
  const sorted = [...areas].sort(
    (a, b) => compareLevels(b.nivel, a.nivel) || (b.pessoas ?? 0) - (a.pessoas ?? 0),
  );
  const oldest = year(s.areas.setorizacao_antiga);
  const newest = year(s.areas.setorizacao_recente);

  return (
    <>
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href="/">Brasil agora</Link> › {m.uf}
          </p>
          <h1>
            {m.nome} <span className="sr-muted">{m.uf}</span>
          </h1>
          <p className="sr-muted">
            {populacao ? `${num(populacao)} habitantes (Censo 2022) · ` : ""}atualizado <Freshness ts={s.gerado_em} />
          </p>
        </div>
        <div className="sr-actions">
          <Link href={`/sala?m=${m.slug}`} className="sr-button">
            Ver no mapa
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
          {reasons(s, stations).map((r) => (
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

      {sorted.length > 0 && (
        <section className="sr-card" aria-labelledby="setores">
          <div className="sr-row">
            <h2 id="setores">Setores que pedem mais atenção</h2>
            <Link href={`/sala?m=${m.slug}`} className="sr-small">
              Ver todos os {num(sorted.length)} no mapa →
            </Link>
          </div>
          <AreasTable rows={sorted.slice(0, 10)} />
        </section>
      )}

      <div className="sr-grid-2">
        {s.areas.por_tipologia && s.areas.por_tipologia.length > 0 && (
          <section className="sr-card" aria-labelledby="tipos">
            <h2 id="tipos">Tipos de risco</h2>
            <p className="sr-muted sr-small">Pessoas morando em setores de cada tipo.</p>
            <Bars data={s.areas.por_tipologia} />
            <p className="sr-muted sr-small">
              Setorização do SGB de {oldest ?? "data desconhecida"}
              {newest && newest !== oldest ? ` a ${newest}` : ""}.
            </p>
          </section>
        )}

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

      <section className="sr-card" aria-labelledby="fontes">
        <h2 id="fontes">De onde vêm os dados</h2>
        <SourceList frescor={s.frescor} />
      </section>

      <LevelLegend />

      <p className="sr-small sr-muted">
        Informação de apoio, não substitui os alertas oficiais. Em emergência, siga a Defesa Civil (199) e o Corpo de
        Bombeiros (193).
      </p>
    </>
  );
}

/** Por que o município está neste nível, em frases curtas. */
function reasons(s: Snapshot, stations: StationNow[]): string[] {
  const out: string[] = [];
  for (const a of s.avisos_ativos) out.push(`Aviso do ${a.provedor.toUpperCase()}: ${a.evento ?? "aviso"} até ${dateTime(a.fim)}.`);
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
  return out;
}

function AreasTable({ rows }: { rows: AreaRow[] }) {
  return (
    <div className="sr-table-wrap">
      <table className="sr-table">
        <thead>
          <tr>
            <th scope="col">Nível</th>
            <th scope="col">Tipo</th>
            <th scope="col">Grau</th>
            <th scope="col" className="sr-num">
              Pessoas
            </th>
            <th scope="col" className="sr-num">
              Chuva 72 h
            </th>
            <th scope="col">
              <span className="sr-visually-hidden">Abrir</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <LevelBadge level={r.nivel} />
              </td>
              <td>{r.tipologia ?? "—"}</td>
              <td>{GRADE_LABEL[r.grau]}</td>
              <td className="sr-num">{num(r.pessoas)}</td>
              <td className="sr-num">{r.chuva_72h == null ? <span className="sr-muted">sem estação</span> : mm(r.chuva_72h)}</td>
              <td>
                <Link href={`/setor/${r.id}`}>Ver setor</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StationsTable({ rows }: { rows: StationNow[] }) {
  const shown = rows.slice(0, 12);
  return (
    <>
      <div className="sr-table-wrap">
        <table className="sr-table">
          <thead>
            <tr>
              <th scope="col">Estação</th>
              <th scope="col" className="sr-num">
                1 h
              </th>
              <th scope="col" className="sr-num">
                24 h
              </th>
              <th scope="col" className="sr-num">
                72 h
              </th>
              <th scope="col">Medido</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id}>
                <td>
                  {x.nome ?? x.codigo} <span className="sr-muted sr-small">{x.provedor.toUpperCase()}</span>
                  {x.nivel !== "normal" && (
                    <>
                      {" "}
                      <LevelBadge level={x.nivel} />
                    </>
                  )}
                </td>
                {x.suspeita ? (
                  <td colSpan={3} className="sr-muted sr-small">
                    Valor em verificação: muito acima das estações vizinhas
                  </td>
                ) : (
                  <>
                    <td className="sr-num">{mm(x.chuva_1h)}</td>
                    <td className="sr-num">{mm(x.chuva_24h)}</td>
                    <td className="sr-num">{mm(x.chuva_72h)}</td>
                  </>
                )}
                <td className="sr-small">{x.medido_em ? <Freshness ts={x.medido_em} /> : <span className="sr-muted">sem dado recente</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length && (
        <p className="sr-muted sr-small">Mostrando as {shown.length} mais chuvosas de {rows.length} estações.</p>
      )}
    </>
  );
}

function Bars({ data }: { data: { tipologia: string; areas: number; pessoas: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.pessoas));
  return (
    <ul className="sr-bars">
      {data.map((d) => (
        <li key={d.tipologia}>
          <span className="sr-bar-label">
            {d.tipologia} <span className="sr-muted">· {num(d.areas)} {d.areas === 1 ? "setor" : "setores"}</span>
          </span>
          <span className="sr-bar-track" aria-hidden="true">
            <span className="sr-bar-fill" style={{ width: `${Math.max(2, (100 * d.pessoas) / max)}%` }} />
          </span>
          <span className="sr-bar-value">{num(d.pessoas)}</span>
        </li>
      ))}
    </ul>
  );
}
