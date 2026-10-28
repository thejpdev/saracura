"use client";

import { useMemo, useState, type ReactNode } from "react";

export type Coluna = {
  label: string;
  /** Número: alinhado à direita, e a primeira ordem é do maior para o menor. */
  num?: boolean;
  /** Primeira ordem do maior para o menor (padrão nas colunas numéricas; útil no nível). */
  desc?: boolean;
  /** Falso deixa a coluna sem ordenação. */
  ordena?: boolean;
};
export type Linha = {
  id: string;
  /** Uma célula por coluna, já formatada (vem pronta do servidor). */
  cells: ReactNode[];
  /** Valor para ordenar cada coluna; nulo vai sempre para o fim. */
  sort: (string | number | null)[];
  /** Texto da busca (nome, estado...). */
  texto?: string;
  /** Valor da linha em cada filtro, pelo id do filtro. */
  tags?: Record<string, string>;
};
export type Filtro = { id: string; label: string; opcoes: { value: string; label: string }[] };

type Ordem = { col: number; dir: 1 | -1 } | null;

const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Tabela com ordenação por coluna, busca e filtros, e um "Limpar" que volta à ordem original. As células chegam
 * prontas do servidor; este componente só escolhe quais linhas mostrar e em que ordem.
 */
export function DataTable({
  colunas,
  linhas,
  filtros = [],
  busca,
  pagina = 0,
  vazio = "Nenhuma linha com esses filtros.",
  rotulo,
}: {
  colunas: Coluna[];
  linhas: Linha[];
  filtros?: Filtro[];
  /** Texto de exemplo do campo de busca; sem ele, a tabela não tem busca. */
  busca?: string;
  /** Mostra só as primeiras N linhas, com "Mostrar mais". 0 mostra todas. */
  pagina?: number;
  vazio?: string;
  rotulo?: string;
}) {
  const [ordem, setOrdem] = useState<Ordem>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Record<string, string>>({});
  const [limite, setLimite] = useState(pagina);

  const visiveis = useMemo(() => {
    const termo = normal(q.trim());
    const out = linhas.filter(
      (l) =>
        (!termo || normal(l.texto ?? "").includes(termo)) &&
        Object.entries(sel).every(([k, v]) => !v || l.tags?.[k] === v),
    );
    if (!ordem) return out;
    return out.toSorted((a, b) => {
      const x = a.sort[ordem.col];
      const y = b.sort[ordem.col];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR");
      return c * ordem.dir;
    });
  }, [linhas, q, sel, ordem]);

  const ativos = (q.trim() ? 1 : 0) + Object.values(sel).filter(Boolean).length + (ordem ? 1 : 0);
  const mostradas = limite ? visiveis.slice(0, limite) : visiveis;

  // 1º clique: número do maior para o menor, texto de A a Z; 2º inverte; 3º volta à ordem original.
  const ordenar = (col: number) =>
    setOrdem((cur) => {
      const primeira: 1 | -1 = (colunas[col].desc ?? colunas[col].num) ? -1 : 1;
      if (cur?.col !== col) return { col, dir: primeira };
      return cur.dir === primeira ? { col, dir: -primeira as 1 | -1 } : null;
    });
  const limpar = () => {
    setOrdem(null);
    setQ("");
    setSel({});
  };

  const temBarra = busca || filtros.length > 0;
  return (
    <div className="sr-dt">
      {(temBarra || ativos > 0) && (
        <div className="sr-dt-bar">
          {busca && (
            <input
              type="search"
              className="sr-dt-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={busca}
              aria-label={busca}
            />
          )}
          {filtros.map((f) => (
            <select
              key={f.id}
              className="sr-dt-select"
              data-on={sel[f.id] ? "" : undefined}
              value={sel[f.id] ?? ""}
              onChange={(e) => setSel((cur) => ({ ...cur, [f.id]: e.target.value }))}
              aria-label={f.label}
            >
              <option value="">{f.label}</option>
              {f.opcoes.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ))}
          <span className="sr-dt-count" role="status">
            {visiveis.length === linhas.length ? linhas.length : `${visiveis.length} de ${linhas.length}`}{" "}
            {linhas.length === 1 ? "linha" : "linhas"}
          </span>
          {ativos > 0 && (
            <button type="button" className="sr-dt-clear" onClick={limpar}>
              Limpar {ordem && ativos === 1 ? "ordenação" : "filtros e ordem"}
            </button>
          )}
        </div>
      )}
      <div className="sr-table-wrap">
        <table className="sr-table sr-dt-table" aria-label={rotulo}>
          <thead>
            <tr>
              {colunas.map((c, i) => {
                const on = ordem?.col === i;
                const cls = c.num ? "sr-num" : undefined;
                if (c.ordena === false)
                  return (
                    <th key={c.label} scope="col" className={cls}>
                      {c.label}
                    </th>
                  );
                return (
                  <th
                    key={c.label}
                    scope="col"
                    className={cls}
                    aria-sort={on ? (ordem!.dir === 1 ? "ascending" : "descending") : undefined}
                  >
                    <button type="button" className="sr-dt-sort" data-on={on || undefined} onClick={() => ordenar(i)}>
                      {c.label}
                      <span className="sr-dt-arrow" aria-hidden="true">
                        {on ? (ordem!.dir === 1 ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {mostradas.map((l) => (
              <tr key={l.id}>
                {l.cells.map((c, i) => (
                  <td key={i} className={colunas[i]?.num ? "sr-num" : undefined}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={colunas.length} className="sr-dt-empty">
                  {vazio}{" "}
                  {ativos > 0 && (
                    <button type="button" className="sr-link-button" onClick={limpar}>
                      Limpar
                    </button>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {limite > 0 && visiveis.length > limite && (
        <button type="button" className="sr-dt-more" onClick={() => setLimite(0)}>
          Mostrar todas as {visiveis.length} linhas
        </button>
      )}
    </div>
  );
}
