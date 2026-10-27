import { LEVEL_HINT } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import { MunicipalitySearch } from "@/components/municipality-search";
import { NotConfigured } from "@/components/not-configured";
import { SalaExplorer } from "@/components/sala-explorer";
import { SourceList } from "@/components/source-list";
import { getAreaFeatures, getMunicipality, getRecentAlerts, getSnapshot, isConfigured } from "@/lib/data";
import { compact, mm } from "@/lib/format";
import type { Municipality } from "@/lib/types";

export const metadata: Metadata = { title: "Sala de situação" };

export default function SalaPage(props: PageProps<"/sala">) {
  return (
    <main className="sr-sala">
      <Suspense fallback={<div className="sr-sala-loading sr-muted">Carregando a sala de situação…</div>}>
        <Sala searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Sala({ searchParams }: Pick<PageProps<"/sala">, "searchParams">) {
  const { m } = await searchParams;
  if (!isConfigured()) return <NotConfigured />;
  const current = typeof m === "string" ? await getMunicipality(m) : null;

  return (
    <>
      <div className="sr-sala-bar">
        <div className="sr-sala-title">
          {current ? (
            <>
              <strong>{current.nome}</strong> <span className="sr-muted">{current.uf}</span>
              <Link href={`/${current.slug}`} className="sr-small">
                Página pública
              </Link>
            </>
          ) : (
            <strong>Sala de situação</strong>
          )}
        </div>
        <MunicipalitySearch destino="sala" placeholder={current ? "Trocar de município" : "Escolha o município"} />
      </div>
      {current ? (
        <Situation mun={current} />
      ) : (
        <div className="sr-empty sr-sala-empty" role="status">
          <p>
            <strong>Escolha um município</strong> na busca acima para ver o mapa das áreas de risco, a chuva medida e os
            avisos em vigor.
          </p>
          <p className="sr-muted">
            Não sabe por onde começar? Veja em <Link href="/">Brasil agora</Link> os municípios que pedem atenção.
          </p>
        </div>
      )}
    </>
  );
}

async function Situation({ mun }: { mun: Municipality }) {
  const [areas, snap, recent] = await Promise.all([
    getAreaFeatures(mun.ibge_code),
    getSnapshot(mun.ibge_code),
    getRecentAlerts(mun.ibge_code),
  ]);
  if (!areas || !snap) return <NotConfigured />;
  const level = snap.nivel ?? "normal";
  const emNivel = snap.em_nivel ?? snap.sob_aviso;

  const aside = (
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
            <dd>{emNivel.areas.toLocaleString("pt-BR")}</dd>
          </div>
          <div>
            <dt>Pessoas nesses setores</dt>
            <dd>{compact(emNivel.pessoas)}</dd>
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

  if (areas.features.length === 0) {
    return (
      <div className="sr-empty sr-sala-empty" role="status">
        <p>
          <strong>{mun.nome} não tem setores de risco no mapeamento do Serviço Geológico do Brasil.</strong> Muitas
          capitais e cidades grandes fazem o próprio mapeamento, que ainda não está no Saracura.
        </p>
        <p>
          A chuva e os avisos do município estão na <Link href={`/${mun.slug}`}>página pública</Link>.
        </p>
      </div>
    );
  }

  return <SalaExplorer areas={areas} aside={aside} />;
}
