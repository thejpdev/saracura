import { connection } from "next/server";
import { ForecastDays } from "@/components/forecast-days";
import { RiverChart, RiverHeadline } from "@/components/river-chart";
import { getForecast, getRiverLevels } from "@/lib/data";
import { absUrl } from "@/lib/site";
import type { RiverStation } from "@/lib/types";

/** Cartão "Nível dos rios": uma régua da ANA por estação do município, com o gráfico de 72 h. */
export function RiverCards({ estacoes, nota }: { estacoes: RiverStation[]; nota?: React.ReactNode }) {
  if (estacoes.length === 0) return null;
  return (
    <section className="sr-card" id="rios" aria-labelledby="rios-titulo">
      <h2 id="rios-titulo">Nível {estacoes.length === 1 ? "do rio" : "dos rios"}</h2>
      {estacoes.map((e) => (
        <div key={e.id} className="sr-river">
          <RiverHeadline estacao={e} />
          <RiverChart estacao={e} />
        </div>
      ))}
      {nota ?? (
        <p className="sr-small sr-muted">
          Altura da água na régua da estação, em cm. Cada rio tem a sua régua: o mesmo número não quer dizer o mesmo
          perigo em outro lugar. As cotas de alerta são definidas pela Defesa Civil de cada município.
        </p>
      )}
    </section>
  );
}

/**
 * Rios e previsão do tempo das páginas públicas (município e setor), em linguagem simples. Nada aparece se não houver
 * dado. A previsão por período, com a rodada do modelo, fica na sala de situação do painel.
 */
export async function RiverForecastSection({
  ibge,
  temSetores,
  embed,
  rios: comRios = true,
}: {
  ibge: string;
  temSetores: boolean;
  /** endereço da página pública do município: mostra o código para incorporar a previsão em outro site */
  embed?: string;
  rios?: boolean;
}) {
  const [rios, previsao] = await Promise.all([comRios ? getRiverLevels(ibge) : [], getForecast(ibge)]);
  await connection(); // a previsão mostra só os períodos que ainda não passaram: depende da hora da visita
  return (
    <>
      {previsao && previsao.periodos.length > 0 && (
        <section className="sr-card" id="previsao" aria-labelledby="previsao-titulo">
          <h2 id="previsao-titulo">Hoje e próximos dias</h2>
          <ForecastDays forecast={previsao} temSetores={temSetores} />
          {embed && <EmbedCode slug={embed} />}
        </section>
      )}
      <RiverCards estacoes={rios} />
    </>
  );
}

/** Código para colocar a previsão no site da prefeitura (um iframe da página /embed/previsao/<município>). */
export function EmbedCode({ slug, aberto = false }: { slug: string; aberto?: boolean }) {
  const codigo = `<iframe src="${absUrl(`/embed/previsao/${slug}`)}" title="Previsão do tempo" width="100%" height="330" style="border:0" loading="lazy"></iframe>`;
  return (
    <details className="sr-embed" open={aberto}>
      <summary className="sr-small">Colocar a previsão do tempo no site da prefeitura</summary>
      <p className="sr-small sr-muted">
        Copie o código abaixo e cole no site. A previsão se atualiza sozinha e mostra o link para esta página.
      </p>
      <textarea readOnly rows={3} className="sr-embed-code" value={codigo} aria-label="Código para incorporar" />
    </details>
  );
}
