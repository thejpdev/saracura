import { connection } from "next/server";
import { ForecastStrip } from "@/components/forecast-strip";
import { RiverChart, RiverHeadline } from "@/components/river-chart";
import { getForecast, getRiverLevels } from "@/lib/data";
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

/** Rios e previsão do tempo da página pública do município. Nada aparece se não houver dado. */
export async function RiverForecastSection({ ibge }: { ibge: string }) {
  const [rios, previsao] = await Promise.all([getRiverLevels(ibge), getForecast(ibge)]);
  await connection(); // a previsão mostra só os períodos que ainda não passaram: depende da hora da visita
  return (
    <>
      {previsao && previsao.periodos.length > 0 && (
        <section className="sr-card" id="previsao" aria-labelledby="previsao-titulo">
          <h2 id="previsao-titulo">Previsão do tempo</h2>
          <ForecastStrip forecast={previsao} />
        </section>
      )}
      <RiverCards estacoes={rios} />
    </>
  );
}
