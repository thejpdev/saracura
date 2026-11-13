import type { DisasterHistory, EnsoRow } from "./types";

/*
 * El Niño e La Niña a partir do ONI (NOAA). Regras da NOAA: há El Niño quando a anomalia fica em +0,5 °C ou mais
 * por pelo menos 5 trimestres móveis seguidos (La Niña: -0,5 °C ou menos). A intensidade vem do pico do episódio.
 * Tudo aqui é cálculo puro sobre dados já em cache: nenhuma consulta nova ao banco por visita.
 */

export type Intensidade = "fraco" | "moderado" | "forte" | "muito forte";
export type Fase = "el_nino" | "la_nina" | "neutro";

export type Episodio = {
  /** primeiro e último mês (central do trimestre) com anomalia no limiar, "AAAA-MM" */
  inicio: string;
  fim: string;
  pico: number;
  intensidade: Intensidade;
  /** "2015–2016" */
  rotulo: string;
};

export function intensidade(anomalia: number): Intensidade {
  const a = Math.abs(anomalia);
  if (a >= 2) return "muito forte";
  if (a >= 1.5) return "forte";
  if (a >= 1) return "moderado";
  return "fraco";
}

const ym = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, "0")}`;

function rotulo(inicio: string, fim: string): string {
  const a = inicio.slice(0, 4);
  const b = fim.slice(0, 4);
  return a === b ? a : `${a}–${b}`;
}

/** Episódios de El Niño (sinal +1) ou La Niña (sinal -1) na série. */
export function episodios(serie: EnsoRow[], sinal: 1 | -1 = 1): Episodio[] {
  const out: Episodio[] = [];
  let corrida: EnsoRow[] = [];
  const fecha = () => {
    if (corrida.length >= 5) {
      const pico = corrida.reduce((m, r) => (r.anomalia * sinal > m * sinal ? r.anomalia : m), 0);
      const inicio = ym(corrida[0].ano, corrida[0].mes);
      const fim = ym(corrida.at(-1)!.ano, corrida.at(-1)!.mes);
      out.push({ inicio, fim, pico, intensidade: intensidade(pico), rotulo: rotulo(inicio, fim) });
    }
    corrida = [];
  };
  for (const r of serie) {
    if (r.anomalia * sinal >= 0.5) corrida.push(r);
    else fecha();
  }
  fecha();
  return out;
}

/**
 * Tabela de referência (NOAA/CPC) dos episódios de El Niño desde 1982, usada enquanto o banco não tem a série
 * (antes da primeira carga do worker). Meses centrais dos trimestres; pico do ONI.
 */
const REFERENCIA: [string, string, number][] = [
  ["1982-04", "1983-06", 2.2],
  ["1986-09", "1988-02", 1.7],
  ["1991-05", "1992-06", 1.7],
  ["1994-09", "1995-03", 1.1],
  ["1997-05", "1998-05", 2.4],
  ["2002-06", "2003-02", 1.3],
  ["2004-07", "2005-02", 0.7],
  ["2006-09", "2007-01", 0.9],
  ["2009-07", "2010-03", 1.6],
  ["2014-10", "2016-04", 2.6],
  ["2018-09", "2019-06", 0.9],
  ["2023-05", "2024-04", 2.0],
];

export function episodiosElNino(serie: EnsoRow[]): Episodio[] {
  if (serie.length >= 60) return episodios(serie, 1);
  return REFERENCIA.map(([inicio, fim, pico]) => ({
    inicio,
    fim,
    pico,
    intensidade: intensidade(pico),
    rotulo: rotulo(inicio, fim),
  }));
}

export const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const TRI = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"];
const TRI_NOME = [
  "dez–fev",
  "jan–mar",
  "fev–abr",
  "mar–mai",
  "abr–jun",
  "mai–jul",
  "jun–ago",
  "jul–set",
  "ago–out",
  "set–nov",
  "out–dez",
  "nov–jan",
];

export type Situacao = {
  fase: Fase;
  anomalia: number;
  intensidade: Intensidade | null;
  /** "ago–out de 2026" */
  periodo: string;
  trimestre: string;
  atualizado_em: string;
  /** anomalia dos últimos 12 trimestres, do mais antigo ao mais novo: mês do meio e o período por extenso */
  recentes: { rotulo: string; periodo: string; anomalia: number }[];
};

/**
 * Situação agora pelo último trimestre publicado. Fase pela regra operacional da NOAA: El Niño a partir de +0,5 °C,
 * La Niña a partir de -0,5 °C (o episódio só é confirmado depois de 5 trimestres; a página explica isso).
 */
export function situacaoAtual(serie: EnsoRow[]): Situacao | null {
  const u = serie.at(-1);
  if (!u) return null;
  const fase: Fase = u.anomalia >= 0.5 ? "el_nino" : u.anomalia <= -0.5 ? "la_nina" : "neutro";
  return {
    fase,
    anomalia: u.anomalia,
    intensidade: fase === "neutro" ? null : intensidade(u.anomalia),
    periodo: `${TRI_NOME[u.mes - 1]} de ${u.ano}`,
    trimestre: TRI[u.mes - 1],
    atualizado_em: serie.reduce((m, r) => (r.atualizado_em > m ? r.atualizado_em : m), u.atualizado_em),
    recentes: serie.slice(-12).map((r) => ({
      rotulo: MESES[r.mes - 1],
      periodo: `${TRI_NOME[r.mes - 1]} de ${r.ano}`,
      anomalia: r.anomalia,
    })),
  };
}

export const FASE_LABEL: Record<Fase, string> = { el_nino: "El Niño", la_nina: "La Niña", neutro: "Neutro" };

// ---------------------------------------------------------------------------------------------------------------
// Impactos regionais no Brasil (consenso do CPTEC/INPE e do INMET para episódios de El Niño)
// ---------------------------------------------------------------------------------------------------------------

export type Impacto = "chuva" | "seca" | "calor";
export const IMPACTO_LABEL: Record<Impacto, string> = {
  chuva: "Mais chuva: enchentes e deslizamentos",
  seca: "Menos chuva: estiagem, rios baixos e queimadas",
  calor: "Mais calor e chuva irregular",
};
export const IMPACTO_UF: Record<string, Impacto> = {
  RS: "chuva",
  SC: "chuva",
  PR: "chuva",
  SP: "calor",
  RJ: "calor",
  MG: "calor",
  ES: "calor",
  MS: "calor",
  MT: "calor",
  GO: "calor",
  DF: "calor",
  TO: "calor",
  BA: "calor",
  SE: "calor",
  AL: "calor",
  AM: "seca",
  PA: "seca",
  RR: "seca",
  AP: "seca",
  AC: "seca",
  RO: "seca",
  MA: "seca",
  PI: "seca",
  CE: "seca",
  RN: "seca",
  PB: "seca",
  PE: "seca",
};
export const IMPACTO_TEXTO: Record<Impacto, string> = {
  chuva:
    "No Sul, o El Niño costuma trazer chuva acima da média na primavera e no início do verão e de novo no outono e inverno do ano seguinte. É o padrão das cheias de 1983, 2015 e 2023 no Rio Grande do Sul e em Santa Catarina.",
  seca: "No Norte e no norte do Nordeste, a chuva costuma ficar abaixo da média, principalmente na estação chuvosa (fevereiro a maio no semiárido). Rios baixos na Amazônia, falta de água e mais queimadas, como em 2015–2016 e 2023–2024.",
  calor:
    "No Sudeste, no Centro-Oeste e no sul da Bahia o sinal na chuva é fraco e varia de um episódio para outro. O que se repete são temperaturas acima da média e ondas de calor.",
};

// ---------------------------------------------------------------------------------------------------------------
// A cidade em anos de El Niño: histórico de desastres (Atlas Digital, MIDR) cruzado com os episódios
// ---------------------------------------------------------------------------------------------------------------

export type Grupo = "chuva" | "seca";
const CHUVA = /enxurrad|inunda|alagam|chuvas? intensa|movimento de massa|deslizament|corrida|queda|rolamento|tempestade|vendaval/i;
const SECA = /estiagem|seca|incêndio florestal|baixa umidade/i;
export function grupoDoTipo(tipo: string | null): Grupo | null {
  if (!tipo) return null;
  if (SECA.test(tipo)) return "seca";
  if (CHUVA.test(tipo)) return "chuva";
  return null;
}

export type CidadeElNino = {
  desde: number;
  ate: number;
  /** registros por ano, em média, com El Niño forte ou muito forte e nos outros meses */
  taxa: Record<Grupo, { forte: number; outros: number; n_forte: number; n_outros: number }>;
  /** episódios fortes do período com os registros de cada um */
  episodios: (Episodio & { chuva: number; seca: number; mortos: number; desabrigados: number })[];
  meses_forte: number;
};

const mesesEntre = (a: string, b: string) =>
  (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;

/**
 * Compara os registros de desastre do município nos meses de El Niño forte (pico de 1,5 °C ou mais) com os
 * outros meses do mesmo período, em registros por ano. Considera o episódio do início ao fim mais 3 meses,
 * porque cheia e estiagem vêm depois do aquecimento do mar.
 */
export function cidadeEmElNino(h: DisasterHistory | null, eps: Episodio[]): CidadeElNino | null {
  if (!h || !h.total || !h.eventos || !h.desde || !h.ate) return null;
  const desde = h.desde;
  const ate = h.ate;
  const janela = (e: Episodio) => {
    const [y, m] = e.fim.split("-").map(Number);
    const fim = new Date(Date.UTC(y, m - 1 + 3, 1));
    return { de: e.inicio, ate: `${fim.getUTCFullYear()}-${String(fim.getUTCMonth() + 1).padStart(2, "0")}` };
  };
  const fortes = eps
    .filter((e) => (e.intensidade === "forte" || e.intensidade === "muito forte") && Number(e.fim.slice(0, 4)) >= desde)
    .map((e) => ({ ...e, ...janela(e) }))
    .map((e) => ({ ...e, de: e.de < `${desde}-01` ? `${desde}-01` : e.de, ate: e.ate > `${ate}-12` ? `${ate}-12` : e.ate }))
    .filter((e) => e.de <= e.ate);
  const total = mesesEntre(`${desde}-01`, `${ate}-12`);
  const meses_forte = fortes.reduce((s, e) => s + mesesEntre(e.de, e.ate), 0);
  const conta = { chuva: { f: 0, o: 0 }, seca: { f: 0, o: 0 } };
  const porEp = fortes.map(() => ({ chuva: 0, seca: 0, mortos: 0, desabrigados: 0 }));
  for (const ev of h.eventos) {
    const g = grupoDoTipo(ev.tipo);
    const mes = ev.data.slice(0, 7);
    const i = fortes.findIndex((e) => mes >= e.de && mes <= e.ate);
    if (i >= 0) {
      porEp[i].mortos += ev.mortos;
      porEp[i].desabrigados += ev.desabrigados;
      if (g) porEp[i][g] += 1;
    }
    if (g) conta[g][i >= 0 ? "f" : "o"] += 1;
  }
  const porAno = (n: number, meses: number) => (meses > 0 ? (n / meses) * 12 : 0);
  const taxa = (g: Grupo) => ({
    forte: porAno(conta[g].f, meses_forte),
    outros: porAno(conta[g].o, total - meses_forte),
    n_forte: conta[g].f,
    n_outros: conta[g].o,
  });
  return {
    desde,
    ate,
    meses_forte,
    taxa: { chuva: taxa("chuva"), seca: taxa("seca") },
    episodios: fortes.map((e, i) => ({ ...e, ...porEp[i] })),
  };
}

/** "1,8 vez mais", "40 % menos", "parecido" */
export function comparacao(forte: number, outros: number): string {
  if (forte === 0 && outros === 0) return "nenhum registro";
  if (outros === 0) return "só em anos de El Niño forte";
  const r = forte / outros;
  if (r >= 1.25) return `${r.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} vez${r >= 2 ? "es" : ""} mais`;
  if (r <= 0.8) return `${Math.round((1 - r) * 100)} % menos`;
  return "parecido com os outros anos";
}
