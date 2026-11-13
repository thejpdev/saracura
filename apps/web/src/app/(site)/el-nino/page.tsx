import Link from "next/link";
import { Suspense } from "react";
import { EnsoGauge, EnsoMapa, EnsoRecentes, anomaliaTexto } from "@/components/enso-visuals";
import { MunicipalitySearch } from "@/components/municipality-search";
import { getEnso } from "@/lib/data";
import { FASE_LABEL, IMPACTO_TEXTO, episodiosElNino, situacaoAtual } from "@/lib/enso";
import { dateTime } from "@/lib/format";
import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "El Niño agora: intensidade e impactos no Brasil",
  description:
    "Índice de El Niño e La Niña atualizado todo mês (ONI da NOAA), o que costuma mudar em cada região do Brasil e o histórico de desastres da sua cidade nos anos de El Niño forte.",
  path: "/el-nino",
});

export default function ElNinoPage() {
  return (
    <main className="sr-page">
      <header className="sr-hero">
        <p className="sr-eyebrow">Clima</p>
        <h1>El Niño agora</h1>
        <p className="sr-lead">
          O El Niño é o aquecimento das águas do Pacífico perto da linha do Equador. Ele muda a chuva no Brasil por meses:
          mais enchentes no Sul, mais seca no Norte e no Nordeste.
        </p>
      </header>
      <Suspense fallback={<p className="sr-muted">Carregando o índice…</p>}>
        <Indice />
      </Suspense>
    </main>
  );
}

async function Indice() {
  const serie = await getEnso();
  const s = situacaoAtual(serie);
  const eps = episodiosElNino(serie).filter((e) => e.inicio >= "1982");
  return (
    <>
      <section className="sr-card sr-enso-agora" aria-labelledby="medidor">
        <h2 id="medidor">Intensidade</h2>
        {s ? (
          <div className="sr-enso-agora-grid">
            <EnsoGauge s={s} />
            <div>
              <p>
                No trimestre de <strong>{s.periodo}</strong> a água do Pacífico ficou <strong>{anomaliaTexto(s.anomalia)}</strong>{" "}
                em relação à média.{" "}
                {s.fase === "neutro"
                  ? "Está na faixa neutra: nem El Niño, nem La Niña."
                  : `É a faixa de ${FASE_LABEL[s.fase]} ${s.intensidade}.`}
              </p>
              <EnsoRecentes s={s} />
              <p className="sr-small sr-muted">
                A NOAA só confirma um episódio depois de 5 trimestres seguidos além de 0,5 °C. Para comparar: o pico de
                2015–16 foi +2,6 °C e o de 2023–24, +2,0 °C.
              </p>
            </div>
          </div>
        ) : (
          <p className="sr-muted">O índice ainda não foi carregado. Ele chega na próxima atualização mensal.</p>
        )}
        <p className="sr-small sr-muted">
          Índice ONI (Oceanic Niño Index) da NOAA, agência dos Estados Unidos para oceano e atmosfera (domínio público),
          publicado uma vez por mês{s ? `; conferido ${dateTime(s.atualizado_em)}` : ""}.
        </p>
      </section>

      <section className="sr-card" aria-labelledby="impactos">
        <h2 id="impactos">O que costuma mudar no Brasil</h2>
        <div className="sr-enso-impactos">
          <EnsoMapa />
          <div className="sr-enso-textos">
            <p>{IMPACTO_TEXTO.chuva}</p>
            <p>{IMPACTO_TEXTO.seca}</p>
            <p>{IMPACTO_TEXTO.calor}</p>
          </div>
        </div>
      </section>

      <section className="sr-card" aria-labelledby="cidade">
        <h2 id="cidade">Minha cidade em anos de El Niño</h2>
        <p className="sr-muted">
          Compare os desastres registrados na sua cidade desde 1991 nos anos de El Niño forte com os outros anos.
        </p>
        <MunicipalitySearch prefixo="/el-nino" placeholder="Digite o nome da cidade" label="Buscar cidade" />
      </section>

      <section className="sr-card" aria-labelledby="episodios">
        <h2 id="episodios">Episódios desde 1982</h2>
        <ul className="sr-enso-eps">
          {eps.toReversed().map((e) => (
            <li key={e.inicio} className={e.intensidade === "forte" || e.intensidade === "muito forte" ? "is-forte" : ""}>
              <strong>{e.rotulo}</strong>
              <span>{e.intensidade}</span>
              <span className="sr-muted">pico {anomaliaTexto(e.pico)}</span>
            </li>
          ))}
        </ul>
        <p className="sr-small sr-muted">
          Intensidade pelo pico do índice: fraco abaixo de 1 °C, moderado até 1,5 °C, forte até 2 °C e muito forte acima.
          Veja também a situação de agora em <Link href="/">Brasil agora</Link>.
        </p>
      </section>
    </>
  );
}
