import type { Metadata } from "next";
import { AREA, NOVIDADES, type Novidade } from "@/content/novidades";

export const metadata: Metadata = {
  title: "Novidades",
  description: "O que mudou no Saracura: cada funcionalidade nova, quando chegou e o que ela faz.",
};

const diaFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
const dia = (d: string) => diaFmt.format(new Date(`${d}T12:00:00Z`));

export default function NovidadesPage() {
  // agrupa por dia, mantendo a ordem do arquivo (mais nova primeiro)
  const dias = NOVIDADES.reduce<{ data: string; itens: Novidade[] }[]>((acc, n) => {
    const ultimo = acc.at(-1);
    if (ultimo?.data === n.data) ultimo.itens.push(n);
    else acc.push({ data: n.data, itens: [n] });
    return acc;
  }, []);

  return (
    <main className="sr-page sr-news">
      <header className="sr-news-head">
        <p className="sr-eyebrow">Novidades</p>
        <h1>O que há de novo no Saracura</h1>
        <p className="sr-lead">Cada funcionalidade nova, quando chegou e o que ela faz.</p>
      </header>

      {dias.map((d) => (
        <section key={d.data} className="sr-news-day" aria-labelledby={`dia-${d.data}`}>
          <h2 id={`dia-${d.data}`} className="sr-news-date">
            <time dateTime={d.data}>{dia(d.data)}</time>
          </h2>
          <div className="sr-news-list">
            {d.itens.map((n) => (
              <article key={n.id} id={n.id} className="sr-news-item">
                <h3>
                  <a href={`#${n.id}`}>{n.titulo}</a>
                </h3>
                <p className="sr-news-areas">{n.areas.map((a) => AREA[a]).join(" · ")}</p>
                <p>{n.resumo}</p>
                {n.itens.length > 0 && (
                  <ul>
                    {n.itens.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
