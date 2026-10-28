import type { ForecastPeriod } from "@/lib/types";

type Icone = "sol" | "lua" | "sol-nuvem" | "lua-nuvem" | "nuvem" | "chuvisco" | "chuva" | "temporal";

/** Ícone do período a partir do tipo de chuva e do texto do INMET (o INMET não manda o código do ícone na API). */
export function iconeDoTempo(p: Pick<ForecastPeriod, "chuva" | "resumo" | "periodo">): Icone {
  const t = (p.resumo ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/trovoada|tempestade|raio/.test(t)) return "temporal";
  if (p.chuva === "forte") return "temporal";
  if (p.chuva === "chuva") return "chuva";
  if (p.chuva === "possivel") return "chuvisco";
  const noite = p.periodo === "noite";
  if (/nublado|encoberto|nebulosidade|nevoeiro/.test(t) && !/parcial|poucas|variavel/.test(t)) return "nuvem";
  if (/nuve|parcial|variavel|nublado/.test(t)) return noite ? "lua-nuvem" : "sol-nuvem";
  return noite ? "lua" : "sol";
}

const ROTULO: Record<Icone, string> = {
  sol: "Céu claro",
  lua: "Céu claro",
  "sol-nuvem": "Algumas nuvens",
  "lua-nuvem": "Algumas nuvens",
  nuvem: "Nublado",
  chuvisco: "Pode chover",
  chuva: "Chuva",
  temporal: "Chuva forte",
};

const SOL = (
  <>
    <circle cx="12" cy="12" r="4" className="sr-wx-sun" />
    <path
      d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"
      className="sr-wx-sun-ray"
    />
  </>
);
const NUVEM = "M7 18h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z";
const NUVEM_ALTA = "M7 14.5h10a3.7 3.7 0 0 0 .5-7.4 5.2 5.2 0 0 0-10 1.4A3 3 0 0 0 7 14.5z";

/** Desenho simples, de linha, que acompanha o texto da previsão (nunca substitui o texto). */
export function WeatherIcon({ p }: { p: Pick<ForecastPeriod, "chuva" | "resumo" | "periodo"> }) {
  const i = iconeDoTempo(p);
  return (
    <svg className={`sr-wx sr-wx-${i}`} viewBox="0 0 24 24" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={ROTULO[i]}>
      {i === "sol" && SOL}
      {i === "lua" && <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" className="sr-wx-moon" />}
      {(i === "sol-nuvem" || i === "lua-nuvem") && (
        <>
          {i === "sol-nuvem" ? (
            <g transform="translate(-3 -3) scale(0.75)">{SOL}</g>
          ) : (
            <path d="M12 9a5 5 0 0 1-6.3-6.3A5 5 0 1 0 12 9z" className="sr-wx-moon" />
          )}
          <path d="M9 19h8.5a3.5 3.5 0 0 0 .5-7 4.8 4.8 0 0 0-9.2 1.3A2.9 2.9 0 0 0 9 19z" className="sr-wx-cloud" />
        </>
      )}
      {i === "nuvem" && <path d={NUVEM} className="sr-wx-cloud" />}
      {(i === "chuvisco" || i === "chuva" || i === "temporal") && <path d={NUVEM_ALTA} className="sr-wx-cloud" />}
      {i === "chuvisco" && <path d="M10 18v1.5M14 18v1.5" className="sr-wx-rain" />}
      {i === "chuva" && <path d="M8.5 17.5 7.5 20.5M12.5 17.5l-1 3M16.5 17.5l-1 3" className="sr-wx-rain" />}
      {i === "temporal" && (
        <>
          <path d="M8 17.5 7 20.5M17 17.5l-1 3" className="sr-wx-rain" />
          <path d="M12.8 15.5 10.8 19h2.6l-1.6 3.5" className="sr-wx-bolt" />
        </>
      )}
    </svg>
  );
}
