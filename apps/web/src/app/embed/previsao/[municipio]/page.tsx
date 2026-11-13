import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ForecastDays } from "@/components/forecast-days";
import { getForecast, getMunicipality, getSnapshot } from "@/lib/data";
import { absUrl } from "@/lib/site";

/*
 * Previsão "Hoje e próximos dias" para incorporar no site da prefeitura (iframe). Mesmas leituras em cache da página
 * do município: abrir o widget em mil sites não gera consulta nova ao banco. Sem cabeçalho do site e fora dos
 * buscadores; o link leva à página completa.
 */
export const metadata: Metadata = { title: "Previsão do tempo", robots: { index: false, follow: false } };

export default function EmbedPrevisao(props: PageProps<"/embed/previsao/[municipio]">) {
  return (
    <main className="sr-embed-page">
      <Suspense fallback={<p className="sr-muted sr-small">Carregando a previsão…</p>}>
        <Previsao params={props.params} />
      </Suspense>
    </main>
  );
}

async function Previsao({ params }: Pick<PageProps<"/embed/previsao/[municipio]">, "params">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  if (!m) notFound();
  const [f, s] = await Promise.all([getForecast(m.ibge_code), getSnapshot(m.ibge_code)]);
  await connection(); // só os dias que ainda não passaram: depende da hora da visita
  const url = absUrl(`/${m.slug}`);
  return (
    <>
      <p className="sr-embed-head">
        <strong>
          {m.nome} ({m.uf})
        </strong>{" "}
        · hoje e próximos dias
      </p>
      {f && f.periodos.length > 0 ? (
        <ForecastDays forecast={f} temSetores={(s?.areas.total ?? 0) > 0} max={4} compacto />
      ) : (
        <p className="sr-muted sr-small">Previsão indisponível no momento.</p>
      )}
      <p className="sr-small">
        <a href={url} target="_blank" rel="noopener">
          Situação completa e áreas de risco no Saracura
        </a>{" "}
        ·{" "}
        <a href={absUrl(`/${m.slug}/kit`)} target="_blank" rel="noopener">
          Kit 72 horas
        </a>
      </p>
    </>
  );
}
