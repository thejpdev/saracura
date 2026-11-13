import { connection } from "next/server";
import { ForecastDays } from "@/components/forecast-days";
import { RiverChart, RiverHeadline } from "@/components/river-chart";
import { getForecast, getRiverLevels } from "@/lib/data";
import { getInmetForecast } from "@/lib/inmet";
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
  rios: comRios = true,
}: {
  ibge: string;
  temSetores: boolean;
  rios?: boolean;
}) {
  const [rios, banco] = await Promise.all([comRios ? getRiverLevels(ibge) : [], getForecast(ibge)]);
  // Município de cliente: previsão do banco, com os mm do ECMWF. Os outros: INMET na hora, em cache, sem banco.
  const previsao = banco && banco.periodos.length > 0 ? banco : await getInmetForecast(ibge);
  await connection(); // a previsão mostra só os períodos que ainda não passaram: depende da hora da visita
  return (
    <>
      {previsao && previsao.periodos.length > 0 && (
        <section className="sr-card" id="previsao" aria-labelledby="previsao-titulo">
          <h2 id="previsao-titulo">Hoje e próximos dias</h2>
          <ForecastDays forecast={previsao} temSetores={temSetores} />
        </section>
      )}
      <RiverCards estacoes={rios} />
    </>
  );
}

