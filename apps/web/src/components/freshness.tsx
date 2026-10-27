"use client";

import { freshnessLabel, freshnessState } from "@saracura/core";
import { useSyncExternalStore } from "react";

const absolute = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

// Relógio compartilhado por todos os selos da página, com passo de 30 s.
let clock = 0;
function subscribeClock(onChange: () => void) {
  clock = Date.now();
  const id = setInterval(() => {
    clock = Date.now();
    onChange();
  }, 30_000);
  return () => clearInterval(id);
}
const readClock = () => (clock ||= Date.now());

/**
 * Selo de frescor de um dado. O HTML em cache traz a hora absoluta; no navegador vira
 * "há 6 min" e se atualiza sozinho, sem depender de quando a página foi gerada.
 */
export function Freshness({ ts, intervalSeconds, prefix }: { ts: string | null; intervalSeconds?: number; prefix?: string }) {
  const nowMs = useSyncExternalStore(subscribeClock, readClock, () => null);
  const now = nowMs === null ? null : new Date(nowMs);

  if (!ts) return <span className="sr-fresh sr-fresh-dead">sem dados</span>;
  const date = new Date(ts);
  const state = now && intervalSeconds ? freshnessState(date, intervalSeconds, now) : null;
  return (
    <time dateTime={ts} title={absolute.format(date)} className={`sr-fresh${state ? ` sr-fresh-${state}` : ""}`}>
      {prefix ? `${prefix} ` : ""}
      {now ? freshnessLabel(date, now) : absolute.format(date)}
    </time>
  );
}
