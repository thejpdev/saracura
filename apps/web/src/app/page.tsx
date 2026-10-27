import Link from "next/link";
import { Suspense } from "react";
import { MunicipalityList } from "@/components/municipality-list";

export default function Home() {
  return (
    <main className="sr-page">
      <section className="sr-hero">
        <p className="sr-eyebrow">Antes da chuva, o plano.</p>
        <h1>Chuva, avisos e áreas de risco do seu município, num só lugar.</h1>
        <p className="sr-lead">
          O Saracura cruza pluviômetros do CEMADEN e da ANA e os avisos do INMET com os setores de risco do Serviço
          Geológico do Brasil. Mostra quem está exposto agora e de onde vem cada número.
        </p>
        <Link href="/sala" className="sr-button">
          Abrir a sala de situação
        </Link>
      </section>

      <section aria-labelledby="mun-title">
        <h2 id="mun-title">Páginas públicas dos municípios</h2>
        <Suspense fallback={<p className="sr-muted">Carregando municípios…</p>}>
          <MunicipalityList />
        </Suspense>
      </section>
    </main>
  );
}
