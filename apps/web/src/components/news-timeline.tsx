"use client";

import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring } from "motion/react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { AREA, type Area, type Novidade } from "@/content/novidades";

const diaFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "numeric", month: "short" });
const anoFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", year: "numeric" });
const data = (d: string) => new Date(`${d}T12:00:00Z`);

const ICONE: Record<Area, ReactNode> = {
  site: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </svg>
  ),
  painel: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M9 9v11" />
    </svg>
  ),
  dados: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </svg>
  ),
};

/**
 * Linha do tempo das novidades: filtro por área, cartões que entram ao rolar e a linha que se preenche com a
 * rolagem. Com "reduzir movimento" ligado no sistema, tudo aparece parado.
 */
export function NewsTimeline({ novidades }: { novidades: Novidade[] }) {
  const [area, setArea] = useState<Area | null>(null);
  const parado = useReducedMotion();
  const trilho = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: trilho, offset: ["start 70%", "end 70%"] });
  const progresso = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });

  const dias = useMemo(() => {
    const lista = area ? novidades.filter((n) => n.areas.includes(area)) : novidades;
    return lista.reduce<{ data: string; itens: Novidade[] }[]>((acc, n) => {
      const ultimo = acc.at(-1);
      if (ultimo?.data === n.data) ultimo.itens.push(n);
      else acc.push({ data: n.data, itens: [n] });
      return acc;
    }, []);
  }, [area, novidades]);

  const contagem = (a: Area | null) => (a ? novidades.filter((n) => n.areas.includes(a)).length : novidades.length);

  return (
    <>
      <div className="sr-news-filter" role="group" aria-label="Filtrar por área">
        {([null, "site", "painel", "dados"] as const).map((a) => (
          <button
            key={a ?? "todas"}
            type="button"
            aria-pressed={area === a}
            onClick={() => setArea(a)}
            className="sr-news-chip"
          >
            {area === a && (
              <motion.span
                layoutId="sr-news-chip-bg"
                className="sr-news-chip-bg"
                transition={parado ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="sr-news-chip-text">
              {a ? AREA[a] : "Todas"} <span className="sr-news-chip-n">{contagem(a)}</span>
            </span>
          </button>
        ))}
      </div>

      <div ref={trilho} className="sr-news-rail">
        <div className="sr-news-line" aria-hidden="true">
          <motion.div className="sr-news-line-fill" style={{ scaleY: parado ? 1 : progresso }} />
        </div>

        <AnimatePresence mode="popLayout" initial={false}>
          {dias.map((d) => (
            <motion.section
              key={d.data}
              layout={!parado}
              className="sr-news-day"
              aria-label={`${diaFmt.format(data(d.data))} de ${anoFmt.format(data(d.data))}`}
              initial={parado ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={parado ? undefined : { opacity: 0 }}
            >
              <div className="sr-news-date">
                <time dateTime={d.data}>
                  <span className="sr-news-date-day">{diaFmt.format(data(d.data)).replace(".", "")}</span>
                  <span className="sr-news-date-year">{anoFmt.format(data(d.data))}</span>
                </time>
              </div>

              <AnimatePresence mode="popLayout" initial={false}>
                {d.itens.map((n, i) => (
                  <motion.article
                    key={n.id}
                    id={n.id}
                    layout={!parado}
                    className="sr-news-card"
                    initial={parado ? false : { opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: "0px 0px -60px 0px" }}
                    exit={parado ? undefined : { opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: parado ? 0 : Math.min(i, 3) * 0.06 }}
                  >
                    <span className="sr-news-dot" aria-hidden="true" />
                    <header className="sr-news-card-head">
                      <span className="sr-news-icon" aria-hidden="true">
                        {ICONE[n.areas[0]]}
                      </span>
                      <div>
                        <h2>{n.titulo}</h2>
                        <ul className="sr-news-tags" aria-label="Onde aparece">
                          {n.areas.map((a) => (
                            <li key={a}>{AREA[a]}</li>
                          ))}
                        </ul>
                      </div>
                    </header>
                    <p className="sr-news-summary">{n.resumo}</p>
                    {n.itens.length > 0 && (
                      <ul className="sr-news-points">
                        {n.itens.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    )}
                  </motion.article>
                ))}
              </AnimatePresence>
            </motion.section>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}
