import { type AlertLevel, LEVEL_HINT } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AreaExplorer } from "@/components/area-explorer";
import { ForecastStrip, resumoPrevisao } from "@/components/forecast-strip";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import { MunicipioSwitch } from "@/components/municipio-switch";
import { TIPO_LOCAL, contagemLocais, ondeEsta } from "@/components/place-list";
import { RiverHeadline } from "@/components/river-chart";
import type { MapPlace } from "@/components/risk-map";
import { MapFocusCard, PublicPlacesAtRisk, TeamPlaces } from "@/components/sala-places";
import { SourceList } from "@/components/source-list";
import { getAreaFeatures, getForecast, getRecentAlerts, getSnapshot } from "@/lib/data";
import { compact, mm, num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { OrgOverview, OrgPlaces, PlaceAtRisk, RiverStation } from "@/lib/types";

export const metadata: Metadata = { title: "Sala de situação" };

export default function SalaPage(props: PageProps<"/painel/sala">) {
  return (
    <div className="sr-sala">
      <Suspense fallback={<div className="sr-sala-loading sr-muted">Carregando a sala de situação…</div>}>
        <Sala searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Sala({ searchParams }: Pick<PageProps<"/painel/sala">, "searchParams">) {
  const { m } = await searchParams;
  const { db, org } = await painelContext("/painel/sala");
  const data = org ? await rpc<OrgOverview>(db, "org_overview", { p_org: org.id }) : null;
  const muns = data?.municipios ?? [];

  if (muns.length === 0) {
    return (
      <div className="sr-empty sr-sala-empty" role="status">
        <p>
          <strong>Nenhum município ligado ao seu cliente ainda.</strong> Quando houver, a sala de situação mostra aqui o
          mapa dos setores, a chuva e os avisos de cada um.
        </p>
      </div>
    );
  }
  const current = muns.find((x) => x.slug === m) ?? muns[0];
  const [areasPub, snap, recent, orgLevels, rios, previsao, locaisRisco, equipe] = await Promise.all([
    getAreaFeatures(current.ibge),
    getSnapshot(current.ibge),
    getRecentAlerts(current.ibge),
    rpc<Record<string, AlertLevel>>(db, "org_area_levels", {
      p_org: org!.id,
      p_ibge: current.ibge,
    }),
    // com o cliente: vêm as cotas que a equipe definiu em Alertas
    rpc<RiverStation[]>(db, "river_levels", { p_ibge: current.ibge, p_org: org!.id }),
    getForecast(current.ibge),
    rpc<PlaceAtRisk[]>(db, "org_places_at_risk", { p_org: org!.id, p_ibge: current.ibge }),
    rpc<OrgPlaces>(db, "org_places", { p_org: org!.id }),
  ]);
  // Locais da equipe aparecem sempre (com o nível do setor); os públicos, só em setor em atenção ou acima
  const NIVEL_ORDEM = { alerta_maximo: 3, alerta: 2, atencao: 1, normal: 0 } as const;
  const proprios = (equipe?.proprios ?? [])
    .filter((p) => p.ibge === current.ibge)
    .sort((a, b) => NIVEL_ORDEM[b.setor?.nivel ?? "normal"] - NIVEL_ORDEM[a.setor?.nivel ?? "normal"]);
  const locais = (locaisRisco ?? []).filter((p) => !p.proprio);
  const pinos: MapPlace[] = proprios.map((p) => ({
    id: p.id,
    nome: p.nome,
    detalhe: [p.subtipo ?? TIPO_LOCAL[p.tipo], p.capacidade != null && `${num(p.capacidade)} pessoas`, ondeEsta(p)]
      .filter(Boolean)
      .join(" · "),
    lat: p.lat,
    lon: p.lon,
  }));
  for (const r of rios ?? []) {
    if (r.lat == null || r.lon == null) continue;
    pinos.push({
      id: `rio:${r.id}`,
      nome: r.nome ?? r.codigo,
      detalhe: `Régua ${r.provedor.toUpperCase()} ${r.codigo} · ${num(r.nivel_cm)} cm agora`,
      lat: r.lat,
      lon: r.lon,
      tipo: "rio",
    });
  }
  const emRisco = proprios.filter((p) => p.setor && p.setor.nivel !== "normal").length;
  const proxima = resumoPrevisao(previsao);
  // Mapa e números com o nível de cada setor pelos limiares do cliente (Alertas), quando já avaliado
  const proprio = Boolean(orgLevels && Object.keys(orgLevels).length);
  const areas =
    areasPub && proprio
      ? {
          ...areasPub,
          features: areasPub.features.map((f) =>
            orgLevels![f.id]
              ? {
                  ...f,
                  properties: { ...f.properties, nivel: orgLevels![f.id] },
                }
              : f,
          ),
        }
      : areasPub;
  const level: AlertLevel = proprio ? current.nivel : (snap?.nivel ?? "normal");
  const emNivel = proprio
    ? areas!.features.reduce(
        (acc, f) =>
          f.properties.nivel === "normal"
            ? acc
            : {
                areas: acc.areas + 1,
                pessoas: acc.pessoas + (f.properties.pessoas ?? 0),
              },
        { areas: 0, pessoas: 0 },
      )
    : snap
      ? (snap.em_nivel ?? snap.sob_aviso)
      : null;

  const aside = snap && (
    <>
      <section aria-labelledby="agora">
        <h2 id="agora">Agora</h2>
        <p>
          <LevelBadge level={level} />
        </p>
        <p className="sr-small">{LEVEL_HINT[level]}</p>
        <p className="sr-small sr-muted">
          {proprio ? (
            <>
              Pelos limiares da sua equipe. <Link href="/painel/alertas">Ajustar</Link>
            </>
          ) : (
            "Pela referência nacional, até a primeira avaliação com os limiares da sua equipe."
          )}
        </p>
        <dl className="sr-dl">
          <div>
            <dt>Setores em atenção ou acima</dt>
            <dd>{num(emNivel?.areas ?? 0)}</dd>
          </div>
          <div>
            <dt>Pessoas nesses setores</dt>
            <dd>{compact(emNivel?.pessoas ?? 0)}</dd>
          </div>
          <div>
            <dt>Maior chuva em 24 h no município</dt>
            <dd>{mm(snap.chuva.max_24h)}</dd>
          </div>
          <div>
            <dt>Maior chuva em 72 h no município</dt>
            <dd>{mm(snap.chuva.max_72h)}</dd>
          </div>
        </dl>
        {proxima && (
          <p className="sr-small">
            <a href="#previsao">{proxima}</a>
          </p>
        )}
      </section>

      <section aria-labelledby="abrigos">
        <h2 id="abrigos">
          Abrigos e locais da equipe {proprios.length > 0 && <span className="sr-count">{proprios.length}</span>}
        </h2>
        {proprios.length === 0 ? (
          <p className="sr-small sr-muted">
            Nenhum cadastrado neste município. <Link href="/painel/locais">Cadastrar</Link>
          </p>
        ) : (
          <>
            <p className="sr-small sr-muted">
              {emRisco > 0
                ? `${emRisco} em setor com nível elevado agora. `
                : "Nenhum em setor com nível elevado agora. "}
              Clique num local para vê-lo no mapa.
            </p>
            <TeamPlaces locais={proprios} />
            <p className="sr-small">
              <Link href="/painel/locais">Ver e editar os locais</Link>
            </p>
          </>
        )}
      </section>

      {locais && locais.length > 0 && (
        <section aria-labelledby="locais">
          <h2 id="locais">
            Escolas e saúde em risco <span className="sr-count">{locais.length}</span>
          </h2>
          <p className="sr-small sr-muted">
            {contagemLocais(locais)} em setores em atenção ou acima. Clique para ver o setor no mapa.
          </p>
          <PublicPlacesAtRisk locais={locais} />
        </section>
      )}

      {rios && rios.length > 0 && (
        <section aria-labelledby="rios">
          <h2 id="rios">Rios</h2>
          {rios.some((r) => r.lat != null) && (
            <p className="sr-small sr-muted">Clique numa estação para vê-la no mapa.</p>
          )}
          <div className="sr-pcards">
            {rios.map((r) =>
              r.lat != null && r.lon != null ? (
                <MapFocusCard key={r.id} id={`rio:${r.id}`}>
                  <RiverHeadline estacao={r} compacto />
                </MapFocusCard>
              ) : (
                <RiverHeadline key={r.id} estacao={r} compacto />
              ),
            )}
          </div>
          <p className="sr-small sr-muted">
            {rios.some((r) => r.cotas) ? (
              <>
                Cotas da sua equipe. <Link href="/painel/alertas#cotas">Ajustar</Link> ·{" "}
              </>
            ) : (
              <>
                <Link href="/painel/alertas#cotas">Definir as cotas de alerta</Link> ·{" "}
              </>
            )}
            <Link href={`/${current.slug}#rios`}>Ver o gráfico</Link>
          </p>
        </section>
      )}

      {previsao && previsao.periodos.length > 0 && (
        <section aria-labelledby="previsao">
          <h2 id="previsao">Previsão</h2>
          <ForecastStrip forecast={previsao} max={6} />
        </section>
      )}

      <section aria-labelledby="mudou">
        <h2 id="mudou">Avisos recebidos (48 h)</h2>
        {recent.length === 0 ? (
          <p className="sr-muted sr-small">Nenhum aviso novo para o município.</p>
        ) : (
          <ol className="sr-timeline">
            {recent.map((a) => (
              <li key={a.id}>
                <Freshness ts={a.received_at} />
                <div>
                  <LevelBadge level={a.severidade} /> {a.evento ?? "Aviso"}{" "}
                  <span className="sr-muted">· {a.provedor.toUpperCase()}</span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="fontes">
        <h2 id="fontes">De onde vêm os dados</h2>
        <SourceList frescor={snap.frescor} />
      </section>
    </>
  );

  return (
    <>
      <div className="sr-sala-bar">
        <div className="sr-sala-title">
          {muns.length > 1 ? (
            <MunicipioSwitch
              current={current.slug}
              options={muns.map((x) => ({
                slug: x.slug,
                label: `${x.nome} (${x.uf})`,
              }))}
            />
          ) : (
            <strong>
              {current.nome} <span className="sr-muted">{current.uf}</span>
            </strong>
          )}
          <LevelBadge level={level} />
        </div>
        <Link href={`/${current.slug}`} className="sr-small">
          Página pública do município
        </Link>
      </div>
      {areas && areas.features.length > 0 ? (
        <AreaExplorer areas={areas} aside={aside} places={pinos} />
      ) : (
        <div className="sr-empty sr-sala-empty" role="status">
          <p>
            <strong>{current.nome} não tem setores de risco no mapeamento do Serviço Geológico do Brasil.</strong> Na
            próxima etapa, sua equipe vai poder desenhar ou importar as próprias áreas aqui.
          </p>
          <p>
            A chuva e os avisos do município estão na <Link href={`/${current.slug}`}>página pública</Link>.
          </p>
        </div>
      )}
    </>
  );
}
