import Link from "next/link";
import { Suspense } from "react";
import { EnsoGauge, EnsoLinhaDoTempo, EnsoRecentes, EnsoRegioes, anomaliaTexto } from "@/components/enso-visuals";
import { MunicipalitySearch } from "@/components/municipality-search";
import { getEnso } from "@/lib/data";
import { FASE_LABEL, episodiosElNino, situacaoAtual } from "@/lib/enso";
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
        <div className="sr-enso-busca">
          <p>
            <strong>Minha cidade em anos de El Niño:</strong> compare os desastres registrados desde 1991 nos anos de El
            Niño forte com os outros anos.
          </p>
          <MunicipalitySearch prefixo="/el-nino" placeholder="Digite o nome da sua cidade" label="Buscar cidade" />
        </div>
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
                Na média de <strong>{s.periodo}</strong> a água do Pacífico ficou <strong>{anomaliaTexto(s.anomalia)}</strong>{" "}
                em relação à média.{" "}
                {s.fase === "neutro"
                  ? "Está na faixa neutra: nem El Niño, nem La Niña."
                  : `É a faixa de ${FASE_LABEL[s.fase]} ${s.intensidade}.`}
              </p>
              <EnsoRecentes s={s} />
              <p className="sr-small sr-muted">
                Os últimos 12 meses. Cada barra é a média de 3 meses e leva o nome do mês do meio: “out” é a média de
                setembro a novembro. Barra para cima, água mais quente que o normal; para baixo, mais fria.
              </p>
              <p className="sr-small sr-muted">
                A NOAA só confirma um episódio depois de 5 trimestres seguidos além de 0,5 °C. Para comparar: o pico de
                2015–2016 foi +2,6 °C e o de 2023–2024, +2,0 °C.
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
        <EnsoRegioes />
        <p className="sr-small sr-muted">
          Padrão mais comum em episódios de El Niño, segundo o CPTEC/INPE. Cada episódio é diferente e o efeito varia
          dentro de cada estado.
        </p>
      </section>

      <section className="sr-card" aria-labelledby="episodios">
        <h2 id="episodios">Episódios desde 1982</h2>
        <p className="sr-muted">
          Cada barra é um El Niño. Quanto mais longa, mais a água do Pacífico esquentou e maior costuma ser o efeito no
          Brasil. Os de 1982–1983, 1997–1998, 2014–2016 e 2023–2024 foram os mais fortes: são os anos das grandes cheias no Sul
          e das secas na Amazônia.
        </p>
        <EnsoLinhaDoTempo eps={eps.toReversed()} />
        <p className="sr-small sr-muted">
          Intensidade pelo pico do índice: fraco abaixo de 1 °C, moderado até 1,5 °C, forte até 2 °C e muito forte acima.
          Veja também a situação de agora em <Link href="/">Brasil agora</Link>.
        </p>
      </section>
    </>
  );
}
