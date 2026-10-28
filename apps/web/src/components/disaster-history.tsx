import { DataTable, type Linha } from "@/components/data-table";
import { Kpi } from "@/components/kpi";
import { getDisasters } from "@/lib/data";
import { compact, num } from "@/lib/format";
import { celulas } from "@/lib/table";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
// R$ 3,7 bi / R$ 12,4 mi / R$ 85 mil
const reais = (n: number) =>
  n >= 1e9
    ? `R$ ${decimal.format(n / 1e9)} bi`
    : n >= 1e6
      ? `R$ ${decimal.format(n / 1e6)} mi`
      : n >= 1e4
        ? `R$ ${num(Math.round(n / 1e3))} mil`
        : `R$ ${num(Math.round(n))}`;

/**
 * O que já aconteceu no município: quantos desastres, de que tipo, em que meses e quem foi atingido, do Atlas
 * Digital de Desastres no Brasil (registros desde 1991; os recentes vêm do S2iD).
 */
export async function DisasterHistory({ ibge, nome }: { ibge: string; nome: string }) {
  const h = await getDisasters(ibge);
  if (!h) return null;
  const titulo = (
    <h2 id="historico">
      Histórico de desastres{h.desde ? ` (${h.desde}–${h.ate})` : ""}
    </h2>
  );
  if (h.total === 0)
    return (
      <section className="sr-card" aria-labelledby="historico">
        {titulo}
        <p className="sr-muted">
          {h.atualizado_em
            ? `Nenhum desastre registrado em ${nome} no Atlas Digital de Desastres no Brasil.`
            : "O histórico de desastres ainda não foi carregado."}
        </p>
      </section>
    );

  const mes = h.por_mes ?? [];
  const maxMes = Math.max(1, ...mes);
  const piores = mes
    .map((n, i) => ({ n, i }))
    .filter((x) => x.n > 0)
    .toSorted((a, b) => b.n - a.n)
    .slice(0, 3)
    .toSorted((a, b) => a.i - b.i);
  const tipos = h.por_tipo ?? [];
  const maxTipo = Math.max(1, ...tipos.map((t) => t.n));
  const eventos = h.eventos ?? [];
  const sem = (n: number) => (n > 0 ? num(n) : <span className="sr-muted">0</span>);

  const linhas: Linha[] = eventos.map((e) => ({
    id: e.protocolo,
    cells: celulas(
      dia(e.data),
      e.tipo ?? "—",
      e.status === "Reconhecido" ? <span className="sr-chip">Reconhecido</span> : <span className="sr-muted">Registro</span>,
      sem(e.mortos),
      sem(e.desabrigados + e.desalojados),
      sem(e.afetados),
    ),
    sort: [e.data, e.tipo, e.status, e.mortos, e.desabrigados + e.desalojados, e.afetados],
    texto: `${e.tipo ?? ""} ${e.data.slice(0, 4)}`,
    tags: { tipo: e.tipo ?? "", status: e.status ?? "" },
  }));

  return (
    <section className="sr-card sr-history" aria-labelledby="historico">
      {titulo}
      <p className="sr-muted">
        {num(h.total)} {h.total === 1 ? "desastre registrado" : "desastres registrados"} em {nome}
        {h.reconhecidos ? `, ${num(h.reconhecidos)} com situação de emergência ou calamidade reconhecida pelo governo federal` : ""}.
      </p>

      <div className="sr-kpis sr-kpis-sm">
        <Kpi label="Mortes" value={num(h.mortos)} />
        <Kpi label="Desabrigados e desalojados" value={compact((h.desabrigados ?? 0) + (h.desalojados ?? 0))} />
        <Kpi label="Moradias danificadas ou destruídas" value={compact(h.moradias)} />
        <Kpi
          label="Danos e prejuízos declarados"
          value={h.prejuizos ? reais(h.prejuizos) : "—"}
          note="valores da época, sem correção"
        />
      </div>

      <div className="sr-history-grid">
        <div>
          <h3>Por tipo</h3>
          <ul className="sr-bars">
            {tipos.slice(0, 6).map((t) => (
              <li
                key={t.tipo}
                className="sr-tip"
                data-tip={`${t.tipo}: ${num(t.n)} ${t.n === 1 ? "registro" : "registros"}${t.mortos > 0 ? `, ${num(t.mortos)} ${t.mortos === 1 ? "morte" : "mortes"}` : ""}`}
              >
                <span className="sr-bar-label">
                  {t.tipo}
                  {t.mortos > 0 && (
                    <span className="sr-muted">
                      {" "}
                      · {num(t.mortos)} {t.mortos === 1 ? "morte" : "mortes"}
                    </span>
                  )}
                </span>
                <span className="sr-bar-track" aria-hidden="true">
                  <span className="sr-bar-fill" style={{ width: `${Math.max(2, (100 * t.n) / maxTipo)}%` }} />
                </span>
                <span className="sr-bar-value">{num(t.n)}</span>
              </li>
            ))}
          </ul>
        </div>
        {piores.length > 0 && (
          <div>
            <h3>Meses de mais risco de chuva forte</h3>
            <p className="sr-small sr-muted">
              Enxurradas, inundações, alagamentos, deslizamentos e chuvas intensas por mês. Mais registros em{" "}
              {piores.map((p) => MESES_LONGOS[p.i]).join(", ").replace(/, ([^,]*)$/, " e $1")}.
            </p>
            <ol className="sr-months" aria-label="Registros por mês">
              {mes.map((n, i) => (
                <li
                  key={MESES[i]}
                  className={`sr-tip${i < 2 ? " sr-tip-start" : i > 9 ? " sr-tip-end" : ""}`}
                  data-tip={`${MESES_LONGOS[i]}: ${n} ${n === 1 ? "registro" : "registros"}`}
                >
                  <span className="sr-month-n">{n > 0 ? n : ""}</span>
                  <span className="sr-month-bar" style={{ height: `${n ? Math.max(6, (100 * n) / maxMes) : 0}%` }} />
                  <span className="sr-month-label">{MESES[i]}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <h3>Registros</h3>
      <DataTable
        rotulo={`Desastres registrados em ${nome}`}
        colunas={[
          { label: "Data" },
          { label: "Tipo" },
          { label: "Situação" },
          { label: "Mortes", num: true },
          { label: "Desabrigados e desalojados", num: true },
          { label: "Afetados", num: true },
        ]}
        linhas={linhas}
        filtros={[
          {
            id: "tipo",
            label: "Todos os tipos",
            opcoes: tipos.map((t) => ({ value: t.tipo, label: `${t.tipo} (${t.n})` })),
          },
          {
            id: "status",
            label: "Registrados e reconhecidos",
            opcoes: [
              { value: "Reconhecido", label: "Só reconhecidos" },
              { value: "Registro", label: "Só registrados" },
            ],
          },
        ]}
        pagina={8}
      />
      <p className="sr-small sr-muted">
        Fonte: Atlas Digital de Desastres no Brasil (Ministério da Integração e do Desenvolvimento Regional), com os
        registros do S2iD. &quot;Reconhecido&quot; é quando o governo federal reconheceu a situação de emergência ou o
        estado de calamidade.
      </p>
    </section>
  );
}
