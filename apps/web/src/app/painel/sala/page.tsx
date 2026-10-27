import { LEVEL_HINT } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AreaExplorer } from "@/components/area-explorer";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import { MunicipioSwitch } from "@/components/municipio-switch";
import { SourceList } from "@/components/source-list";
import { getMyOrgs, pickOrg, requireUser, userClient } from "@/lib/auth";
import { getAreaFeatures, getRecentAlerts, getSnapshot } from "@/lib/data";
import { compact, mm, num } from "@/lib/format";
import type { OrgOverview } from "@/lib/types";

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
  await requireUser("/painel/sala");
  const { m } = await searchParams;
  const db = await userClient();
  const org = await pickOrg(await getMyOrgs(db));
  const { data } = org ? await db.rpc("org_overview", { p_org: org.id }) : { data: null };
  const muns = (data as OrgOverview | null)?.municipios ?? [];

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
  const [areas, snap, recent] = await Promise.all([
    getAreaFeatures(current.ibge),
    getSnapshot(current.ibge),
    getRecentAlerts(current.ibge),
  ]);
  const level = snap?.nivel ?? "normal";
  const emNivel = snap ? (snap.em_nivel ?? snap.sob_aviso) : null;

  const aside = snap && (
    <>
      <section aria-labelledby="agora">
        <h2 id="agora">Agora</h2>
        <p>
          <LevelBadge level={level} />
        </p>
        <p className="sr-small">{LEVEL_HINT[level]}</p>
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
      </section>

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
              options={muns.map((x) => ({ slug: x.slug, label: `${x.nome} (${x.uf})` }))}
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
        <AreaExplorer areas={areas} aside={aside} />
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
