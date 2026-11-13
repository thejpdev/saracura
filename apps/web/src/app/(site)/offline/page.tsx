import type { Metadata } from "next";
import { KitsSalvos, TentarDeNovo } from "@/components/offline";

export const metadata: Metadata = {
  title: "Sem conexão",
  robots: { index: false },
};

/*
 * Tela que o app mostra quando a página pedida não chega por falta de internet. O service worker (public/sw.js)
 * guarda esta página na instalação; ela não lê o banco e não tem dado de risco, que poderia estar velho.
 */
export default function OfflinePage() {
  return (
    <main className="sr-page sr-offline">
      <section className="sr-card sr-offline-card" aria-labelledby="offline-t">
        <svg className="sr-offline-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 15.8a4.8 4.8 0 0 1 6.4 0M12 19.5h.01M3 3l18 18" />
        </svg>
        <h1 id="offline-t">Sem conexão com a internet</h1>
        <p className="sr-muted">
          A chuva, os avisos e o nível de agora precisam de internet, e o Saracura não mostra dado antigo como se fosse
          atual. Quando a conexão voltar, a página abre sozinha.
        </p>
        <TentarDeNovo />
      </section>

      <section className="sr-card" aria-labelledby="emergencia">
        <h2 id="emergencia">Em emergência, ligue</h2>
        <ul className="sr-offline-fones">
          <li>
            <a href="tel:199">
              <strong>199</strong> Defesa Civil
            </a>
          </li>
          <li>
            <a href="tel:193">
              <strong>193</strong> Bombeiros
            </a>
          </li>
          <li>
            <a href="tel:192">
              <strong>192</strong> SAMU
            </a>
          </li>
        </ul>
        <p className="sr-small sr-muted">A ligação funciona mesmo sem internet, se houver sinal de celular.</p>
      </section>

      <section className="sr-card" aria-labelledby="kits">
        <h2 id="kits">Kits 72 horas salvos neste aparelho</h2>
        <KitsSalvos />
      </section>
    </main>
  );
}
