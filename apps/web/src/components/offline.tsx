"use client";

import { useEffect, useState } from "react";

/** Recarrega quando a conexão volta; o botão tenta na hora. */
export function TentarDeNovo() {
  useEffect(() => {
    const voltar = () => location.reload();
    window.addEventListener("online", voltar);
    return () => window.removeEventListener("online", voltar);
  }, []);
  return (
    <button type="button" className="sr-button" onClick={() => location.reload()}>
      Tentar de novo
    </button>
  );
}

type Kit = { href: string; nome: string };

/** Nome do município a partir do título guardado ("Kit de emergência 72 horas em Petrópolis (RJ) · Saracura") */
function nomeDoTitulo(html: string, href: string): string {
  const t = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  const nome = t.match(/ em (.+?)(?: · |$)/)?.[1];
  return nome ? nome.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&") : href.split("/")[1];
}

/** Páginas do kit que o service worker guardou quando a pessoa abriu com internet */
export function KitsSalvos() {
  const [kits, setKits] = useState<Kit[] | null>(null);
  useEffect(() => {
    (async () => {
      try {
        if (!("caches" in window)) return setKits([]);
        const cache = await caches.open("sr-kit");
        const lista = await Promise.all(
          (await cache.keys()).map(async (req) => {
            const href = new URL(req.url).pathname;
            const resp = await cache.match(req);
            return { href, nome: nomeDoTitulo(resp ? await resp.text() : "", href) };
          }),
        );
        setKits(lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
      } catch {
        setKits([]);
      }
    })();
  }, []);
  if (kits === null) return <p className="sr-muted sr-small">Procurando…</p>;
  if (kits.length === 0)
    return (
      <p className="sr-muted">
        Nenhum kit salvo ainda. Quando você abre o Kit 72 horas de um município com internet, ele fica guardado aqui
        para consultar sem conexão, com a lista que você marcou.
      </p>
    );
  return (
    <ul className="sr-offline-kits">
      {kits.map((k) => (
        // link comum (não o do Next): sem internet, a navegação precisa passar pelo service worker
        <li key={k.href}>
          <a href={k.href} className="sr-button sr-button-ghost">
            Kit 72 horas · {k.nome}
          </a>
        </li>
      ))}
    </ul>
  );
}
