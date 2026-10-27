import type { Metadata } from "next";
import { Suspense } from "react";
import { Freshness } from "@/components/freshness";
import { LevelBadge } from "@/components/level-badge";
import { NotConfigured } from "@/components/not-configured";
import { RiskMap } from "@/components/risk-map";
import { getAreaFeatures, getMunicipality, getRecentAlerts, getSnapshot, isConfigured, listMunicipalities } from "@/lib/data";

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
  const slug = typeof m === "string" ? m : undefined;
  const [list, mun] = await Promise.all([listMunicipalities(), slug ? getMunicipality(slug) : null]);
  const current = mun ?? (list.length === 1 ? list[0] : null);

  return (
    <>
      <form className="sr-sala-bar" action="/sala">
        <label htmlFor="m">Município</label>
        <select id="m" name="m" defaultValue={current?.slug ?? ""}>
          <option value="" disabled>
            {list.length ? "Escolha…" : "Nenhum carregado"}
          </option>
          {list.map((x) => (
            <option key={x.slug} value={x.slug}>
              {x.nome} ({x.uf})
            </option>
          ))}
        </select>
        <button type="submit" className="sr-button sr-button-sm">
          Abrir
        </button>
      </form>
      {current ? (
        <Situation ibge={current.ibge_code} />
      ) : (
        <div className="sr-empty sr-sala-empty" role="status">
          {list.length
            ? "Escolha um município para ver o mapa de risco."
            : "Ainda não há municípios com áreas de risco carregadas. Elas aparecem aqui depois da primeira importação do SGB."}
        </div>
      )}
    </>
  );
}

async function Situation({ ibge }: { ibge: string }) {
  const [areas, snap, recent] = await Promise.all([getAreaFeatures(ibge), getSnapshot(ibge), getRecentAlerts(ibge)]);
  if (!areas || !snap) return <NotConfigured />;
  const hot = areas.features
    .filter((f) => f.properties.nivel !== "normal")
    .sort((a, b) => (b.properties.pessoas ?? 0) - (a.properties.pessoas ?? 0))
    .slice(0, 8);

  return (
    <div className="sr-sala-body">
      <RiskMap areas={areas} />
      <aside className="sr-sala-side" aria-label="Situação">
        <section>
          <h2>Agora</h2>
          <p className="sr-big">
            {snap.sob_aviso.areas.toLocaleString("pt-BR")}{" "}
            <span>{snap.sob_aviso.areas === 1 ? "área sob aviso" : "áreas sob aviso"}</span>
          </p>
          <p className="sr-muted">
            {snap.sob_aviso.pessoas.toLocaleString("pt-BR")} pessoas expostas de{" "}
            {snap.areas.pessoas.toLocaleString("pt-BR")} em áreas de risco
          </p>
          {hot.length > 0 && (
            <ul className="sr-list">
              {hot.map((f) => (
                <li key={f.id}>
                  <LevelBadge level={f.properties.nivel} /> {f.properties.tipologia ?? "Área"}{" "}
                  <span className="sr-muted">· {(f.properties.pessoas ?? 0).toLocaleString("pt-BR")} pessoas</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2>O que mudou (48 h)</h2>
          {recent.length === 0 ? (
            <p className="sr-muted">Nenhum aviso novo para o município.</p>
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

        <section>
          <h2>Fontes</h2>
          <ul className="sr-sources">
            {snap.frescor.map((f) => (
              <li key={f.fonte}>
                <span className={`sr-dot sr-dot-${f.saude}`} aria-hidden="true" />
                <span>{f.provedor.toUpperCase()}</span>
                <span className="sr-muted">
                  {f.saude === "sem_dados" ? "sem coleta" : <Freshness ts={f.dado_mais_recente} />}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
