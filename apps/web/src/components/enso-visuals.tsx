import { FASE_LABEL, IMPACTO_TEXTO, IMPACTO_UF, type Episodio, type Impacto, type Situacao } from "@/lib/enso";
import { UF_NOME } from "@/lib/uf";

const MIN = -2.5;
const MAX = 2.5;
const fmt = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`;
export const anomaliaTexto = fmt;

/** Ponto no semicírculo (raio r, centro 100,100) para um valor do índice. */
function ponto(v: number, r: number): [number, number] {
  const t = (Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN); // 0 a 1
  const ang = Math.PI * (1 - t);
  return [100 + r * Math.cos(ang), 100 - r * Math.sin(ang)];
}
function arco(de: number, ate: number, r: number): string {
  const [x1, y1] = ponto(de, r);
  const [x2, y2] = ponto(ate, r);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** Medidor do ONI: faixas de La Niña, neutro e El Niño (fraco a muito forte) e o ponteiro no último trimestre. */
export function EnsoGauge({ s }: { s: Situacao }) {
  const [px, py] = ponto(s.anomalia, 70);
  const faixas: [number, number, string][] = [
    [MIN, -0.5, "is-nina"],
    [-0.5, 0.5, "is-neutro"],
    [0.5, 1, "is-nino-1"],
    [1, 1.5, "is-nino-2"],
    [1.5, 2, "is-nino-3"],
    [2, MAX, "is-nino-4"],
  ];
  return (
    <figure className="sr-enso-gauge">
      <svg viewBox="0 0 200 118" role="img" aria-label={`Índice ONI em ${fmt(s.anomalia)}: ${FASE_LABEL[s.fase]}`}>
        {faixas.map(([a, b, c]) => (
          <path key={c} d={arco(a, b, 80)} className={`sr-enso-faixa ${c}`} />
        ))}
        {[-2, -1, 0, 1, 2].map((v) => {
          const [x, y] = ponto(v, 98);
          return (
            <text key={v} x={x} y={y + 3} className="sr-enso-tick" textAnchor="middle">
              {v > 0 ? `+${v}` : v}
            </text>
          );
        })}
        <line x1="100" y1="100" x2={px.toFixed(1)} y2={py.toFixed(1)} className="sr-enso-needle" />
        <circle cx="100" cy="100" r="5" className="sr-enso-hub" />
      </svg>
      <figcaption>
        <strong className="sr-enso-valor">{fmt(s.anomalia)}</strong>
        <span>
          {FASE_LABEL[s.fase]}
          {s.intensidade ? ` ${s.intensidade}` : ""}
        </span>
      </figcaption>
    </figure>
  );
}

/** Barras do índice nos últimos 12 trimestres. */
export function EnsoRecentes({ s }: { s: Situacao }) {
  const max = Math.max(1, ...s.recentes.map((r) => Math.abs(r.anomalia)));
  return (
    <ol className="sr-enso-bars" aria-label="Índice nos últimos 12 trimestres">
      {s.recentes.map((r) => (
        <li key={r.rotulo} title={`${r.rotulo}: ${fmt(r.anomalia)}`}>
          <span className="sr-enso-bar-area">
            <span
              className={`sr-enso-bar ${r.anomalia >= 0.5 ? "is-nino" : r.anomalia <= -0.5 ? "is-nina" : "is-neutro"}`}
              style={{
                height: `${(Math.abs(r.anomalia) / max) * 50}%`,
                [r.anomalia >= 0 ? "bottom" : "top"]: "50%",
              }}
            />
          </span>
          <span className="sr-enso-bar-label">{r.rotulo.split(" ")[0]}</span>
        </li>
      ))}
    </ol>
  );
}

const REGIAO: Record<Impacto, { titulo: string; onde: string }> = {
  chuva: { titulo: "Mais chuva", onde: "Sul" },
  seca: { titulo: "Menos chuva", onde: "Norte e norte do Nordeste" },
  calor: { titulo: "Mais calor", onde: "Sudeste, Centro-Oeste e leste do Nordeste" },
};

/** Ícone de linha de cada impacto (24×24). */
function IconeImpacto({ tipo }: { tipo: Impacto }) {
  const d = {
    chuva: "M7 14h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14zM8 17l-1 3M12 17l-1 3M16 17l-1 3",
    seca: "M12 3v2M12 13v2M5.6 5.6l1.4 1.4M17 7l1.4-1.4M4 9h2M18 9h2M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20h18M6 20l2-3 2 2 3-4 2 3 3-1",
    calor: "M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0zM12 9v7M17 6h3M17 9h2",
  }[tipo];
  return (
    <svg viewBox="0 0 24 24" className="sr-enso-icone" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/**
 * O que o El Niño costuma mudar no Brasil: um cartão por tipo de impacto, com os estados de cada um. Com destaque,
 * o cartão do estado do município vem primeiro e marcado.
 */
export function EnsoRegioes({ destaque }: { destaque?: string }) {
  const tipos: Impacto[] = ["chuva", "seca", "calor"];
  const alvo = destaque ? IMPACTO_UF[destaque] : undefined;
  const ordem = alvo ? [alvo, ...tipos.filter((t) => t !== alvo)] : tipos;
  return (
    <div className="sr-enso-regioes">
      {ordem.map((t) => {
        const ufs = Object.keys(IMPACTO_UF).filter((uf) => IMPACTO_UF[uf] === t).sort();
        return (
          <article key={t} className={`sr-enso-regiao is-${t}${alvo === t ? " is-destaque" : ""}`}>
            <header>
              <IconeImpacto tipo={t} />
              <div>
                <h3>{REGIAO[t].titulo}</h3>
                <p>{REGIAO[t].onde}</p>
              </div>
            </header>
            <p className="sr-small">{IMPACTO_TEXTO[t]}</p>
            <ul className="sr-enso-ufs" aria-label="Estados">
              {ufs.map((uf) => (
                <li key={uf} title={UF_NOME[uf] ?? uf} className={uf === destaque ? "is-destaque" : undefined}>
                  {uf}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

/**
 * Episódios de El Niño numa linha do tempo: uma barra por episódio, do mais recente ao mais antigo. O comprimento é
 * o pico do aquecimento; as linhas tracejadas marcam onde começa cada intensidade.
 */
export function EnsoLinhaDoTempo({ eps }: { eps: Episodio[] }) {
  const teto = 3.8; // sobra espaço à direita da maior barra para o rótulo
  const pos = (v: number) => `${(Math.min(v, teto) / teto) * 100}%`;
  const marcas: [number, string][] = [
    [1, "moderado"],
    [1.5, "forte"],
    [2, "muito forte"],
  ];
  return (
    <div className="sr-enso-linha">
      <div className="sr-enso-linha-escala" aria-hidden="true">
        <span />
        <span className="sr-enso-linha-trilho">
          {marcas.map(([v, r]) => (
            <span key={v} style={{ left: pos(v) }}>
              {r}
            </span>
          ))}
        </span>
      </div>
      <ol>
        {eps.map((e) => (
          <li key={e.inicio}>
            <span className="sr-enso-linha-ano">{e.rotulo}</span>
            <span className="sr-enso-linha-trilho">
              {marcas.map(([v]) => (
                <span key={v} className="sr-enso-linha-marca" style={{ left: pos(v) }} aria-hidden="true" />
              ))}
              <span className={`sr-enso-linha-barra is-${e.intensidade.replace(" ", "-")}`} style={{ width: pos(e.pico) }} />
              <span className="sr-enso-linha-valor">
                <strong>{e.intensidade}</strong> {fmt(e.pico)}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
