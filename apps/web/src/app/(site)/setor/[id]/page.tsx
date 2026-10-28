import { GRADE_LABEL, LEVEL_HINT, LEVEL_META } from "@saracura/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyLink } from "@/components/copy-link";
import { Freshness } from "@/components/freshness";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { NotConfigured } from "@/components/not-configured";
import { PlaceList, contagemLocais } from "@/components/place-list";
import { RiskMap } from "@/components/risk-map";
import { RainSpark } from "@/components/rain-chart";
import { RainGauges } from "@/components/rain-gauges";
import { RainSection } from "@/components/rain-section";
import { getAreaPlaces, getRainHistory, getRiskArea, isConfigured } from "@/lib/data";
import { avisosUnicos, dateTime, mm, num, year } from "@/lib/format";
import type { AreaCollection, RiskAreaDetail } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/setor/[id]">) {
  const { id } = await params;
  const a = await getRiskArea(id);
  return {
    title: a ? `Setor de ${(a.tipologia ?? "risco").toLowerCase()} · ${a.municipio.nome} (${a.municipio.uf})` : "Setor de risco",
  };
}

export default function SetorPage(props: PageProps<"/setor/[id]">) {
  return (
    <main className="sr-page">
      <Suspense fallback={<p className="sr-muted">Carregando o setor…</p>}>
        <Setor params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Setor({ params, searchParams }: Pick<PageProps<"/setor/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const { chuva } = await searchParams;
  if (!isConfigured()) return <NotConfigured />;
  const [a, hist, locais] = await Promise.all([getRiskArea(id), getRainHistory({ area: id }, 3), getAreaPlaces(id)]);
  if (!a) notFound();
  const spark = new Map((hist?.estacoes ?? []).map((e) => [`${e.provedor}:${e.nome}`, e.horas]));

  const asCollection: AreaCollection = {
    type: "FeatureCollection",
    bbox: a.bbox,
    features: [
      {
        type: "Feature",
        id: a.id,
        geometry: a.geometry,
        properties: {
          grau: a.grau,
          tipologia: a.tipologia,
          pessoas: a.pessoas,
          origem: a.origem,
          data_referencia: a.data_referencia,
          nivel: a.nivel,
          chuva_24h: a.chuva?.chuva_24h ?? null,
          chuva_72h: a.chuva?.chuva_72h ?? null,
          atualizado_em: a.chuva?.atualizado_em ?? null,
        },
      },
    ],
  };
  const ref = year(a.data_referencia);

  return (
    <>
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href="/">Brasil agora</Link> › <Link href={`/${a.municipio.slug}`}>{a.municipio.nome} ({a.municipio.uf})</Link> ›
            Setor
          </p>
          <h1>Setor de {(a.tipologia ?? "risco").toLowerCase()}</h1>
          <p className="sr-muted">
            Grau de risco {GRADE_LABEL[a.grau].toLowerCase()} ·{" "}
            {a.origem === "sgb" ? `mapeado pelo Serviço Geológico do Brasil${ref ? ` em ${ref}` : ""}` : "área cadastrada pela Defesa Civil"}
          </p>
        </div>
        <div className="sr-actions">
          <Link href={`/${a.municipio.slug}?setor=${a.id}#mapa`} className="sr-button">
            Ver no mapa do município
          </Link>
          <CopyLink />
        </div>
      </header>

      <section className={`sr-status sr-status-${a.nivel}`} aria-label="Situação agora">
        <div>
          <LevelBadge level={a.nivel} />
          <p className="sr-status-hint">{LEVEL_HINT[a.nivel]}</p>
        </div>
        <ul className="sr-reasons">{why(a)}</ul>
      </section>

      <section className="sr-kpis" aria-label="Resumo do setor">
        <Kpi label="Pessoas no setor" value={num(a.pessoas)} note="estimativa do SGB na data do mapeamento" />
        <Kpi label="Domicílios" value={num(a.domicilios)} note={a.edificacoes ? `${num(a.edificacoes)} edificações` : undefined} />
        <Kpi
          label="Chuva em 24 h"
          value={mm(a.chuva?.chuva_24h)}
          note={a.chuva?.estacoes ? `média de ${a.chuva.estacoes} ${a.chuva.estacoes === 1 ? "estação" : "estações"} a até 10 km` : "sem estação a 10 km"}
        />
        <Kpi label="Chuva em 72 h" value={mm(a.chuva?.chuva_72h)} note={a.chuva?.chuva_1h != null ? `última hora: ${mm(a.chuva.chuva_1h)}` : undefined} />
      </section>

      <div className="sr-chart-cols">
        <RainSection alvo={{ area: a.id }} periodo={chuva} href={`/setor/${a.id}`} nome="este setor" />
        {a.chuva?.estacoes ? (
          <section className="sr-card" aria-labelledby="falta">
            <h2 id="falta">Quanto falta para o próximo nível</h2>
            <p className="sr-muted sr-small">
              Basta uma das três janelas passar do limiar para o setor subir de nível.
            </p>
            <RainGauges h1={a.chuva.chuva_1h} h24={a.chuva.chuva_24h} h72={a.chuva.chuva_72h} />
            <p className="sr-muted sr-small">
              Limiares de referência nacional. <Link href="/metodologia#nivel">Como calculamos</Link>
            </p>
          </section>
        ) : null}
      </div>

      <section className="sr-card sr-map-card" aria-label="Mapa do setor">
        <div className="sr-map-sm">
          <RiskMap areas={asCollection} linkToArea={false} label="Mapa do setor de risco" />
        </div>
      </section>

      {locais.length > 0 && (
        <section className="sr-card" aria-labelledby="locais">
          <h2 id="locais">Locais no setor</h2>
          <p className="sr-muted sr-small">
            {contagemLocais(locais)} dentro do setor ou a até 100 m dele.
          </p>
          <PlaceList locais={locais} />
          <p className="sr-small sr-muted">
            Unidades de saúde do CNES (Ministério da Saúde) e escolas do cadastro de endereços do Censo 2022 (IBGE).
            A posição vem dessas bases e pode ter erro de alguns metros.
          </p>
        </section>
      )}

      <section className="sr-card" aria-labelledby="estacoes">
        <h2 id="estacoes">Estações a até 10 km</h2>
        {a.estacoes.length === 0 ? (
          <p className="sr-muted">Nenhum pluviômetro a até 10 km. A chuva deste setor não é medida diretamente.</p>
        ) : (
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th scope="col">Estação</th>
                  <th scope="col" className="sr-num">
                    Distância
                  </th>
                  <th scope="col" className="sr-num">
                    24 h
                  </th>
                  <th scope="col" className="sr-num">
                    72 h
                  </th>
                  <th scope="col">Últimas 24 h</th>
                  <th scope="col">Medido</th>
                </tr>
              </thead>
              <tbody>
                {a.estacoes.map((e, i) => (
                  <tr key={`${e.nome}-${i}`}>
                    <td>
                      {e.nome ?? "Estação"} <span className="sr-muted sr-small">{e.provedor.toUpperCase()}</span>
                    </td>
                    <td className="sr-num">{e.distancia_km.toLocaleString("pt-BR")} km</td>
                    <td className="sr-num">{mm(e.chuva_24h)}</td>
                    <td className="sr-num">{mm(e.chuva_72h)}</td>
                    <td>
                      {spark.get(`${e.provedor}:${e.nome}`) ? (
                        <RainSpark
                          pontos={spark.get(`${e.provedor}:${e.nome}`)!}
                          label={`Chuva por hora nas últimas 24 h em ${e.nome ?? "estação"}`}
                        />
                      ) : (
                        <span className="sr-muted sr-small">—</span>
                      )}
                    </td>
                    <td className="sr-small">
                      {e.medido_em ? (
                        <Freshness ts={e.medido_em} />
                      ) : (
                        <span className="sr-muted">sem dado recente</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="sr-grid-2">
        <section className="sr-card" aria-labelledby="sobre">
          <h2 id="sobre">Sobre este setor</h2>
          <dl className="sr-dl">
            <div>
              <dt>Tipo de processo</dt>
              <dd>{a.tipologia ?? "Não informado"}</dd>
            </div>
            <div>
              <dt>Grau de risco</dt>
              <dd>{GRADE_LABEL[a.grau]}</dd>
            </div>
            <div>
              <dt>Data do mapeamento</dt>
              <dd>{ref ?? "Não informada"}</dd>
            </div>
            <div>
              <dt>Fonte</dt>
              <dd>{a.origem === "sgb" ? "Serviço Geológico do Brasil" : "Defesa Civil municipal"}</dd>
            </div>
          </dl>
          {a.descricao && <p className="sr-small">{a.descricao}</p>}
          {ref && Number(ref) < 2015 && (
            <p className="sr-note">Mapeamento de {ref}: a ocupação e o número de pessoas podem ter mudado.</p>
          )}
        </section>
      </div>

      <p className="sr-small sr-muted">
        Informação de apoio, não substitui os alertas oficiais. Em emergência, siga a Defesa Civil (199) e o Corpo de
        Bombeiros (193).
      </p>
    </>
  );
}

function why(a: RiskAreaDetail) {
  const items: string[] = [];
  for (const av of avisosUnicos(a.avisos)) items.push(`Aviso do ${av.provedor.toUpperCase()}: ${av.evento ?? "aviso"} (${LEVEL_META[av.severidade].label.toLowerCase()}) até ${dateTime(av.fim)}.`);
  if (a.nivel_chuva !== "normal")
    items.push(`Chuva medida perto do setor está no nível ${LEVEL_META[a.nivel_chuva].label.toLowerCase()}: ${mm(a.chuva?.chuva_72h)} em 72 h.`);
  if (items.length === 0)
    items.push(a.chuva?.estacoes ? "Sem aviso em vigor e chuva abaixo das referências." : "Sem aviso em vigor. Não há estação a até 10 km para medir a chuva.");
  return items.map((t) => <li key={t}>{t}</li>);
}
