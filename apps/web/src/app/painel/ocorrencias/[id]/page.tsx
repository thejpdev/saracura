import { LEVEL_META } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { RainChart } from "@/components/rain-chart";
import { getMunicipality, getRainBetween } from "@/lib/data";
import { compact, dateTime, num } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/incidents";
import { painelContext, rpc } from "@/lib/painel";
import type { IncidentDetail, ThresholdLevel } from "@/lib/types";
import { anotar, marcarAcao, mudarOcorrencia } from "../../actions";

export const metadata: Metadata = { title: "Ocorrência" };

const NIVEIS: ThresholdLevel[] = ["atencao", "alerta", "alerta_maximo"];
/** Eventos da linha do tempo que viram marco no gráfico de chuva. */
const MARCO: Record<string, string> = { aberta: "Aberta", nivel_alterado: "Nível mudou", status: "Status" };

export default function OcorrenciaPage(props: PageProps<"/painel/ocorrencias/[id]">) {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando a ocorrência…</p>}>
      <Ocorrencia params={props.params} />
    </Suspense>
  );
}

async function Ocorrencia({ params }: Pick<PageProps<"/painel/ocorrencias/[id]">, "params">) {
  const { id } = await params;
  const { db } = await painelContext(`/painel/ocorrencias/${id}`);
  const o = /^[0-9a-f-]{36}$/i.test(id) ? await rpc<IncidentDetail>(db, "incident_detail", { p_id: id }) : null;
  if (!o) notFound();

  const mun = await getMunicipality(o.municipio.slug);
  const chuva = mun ? await getRainBetween(mun.ibge_code, o.aberta_em, o.encerrada_em) : null;
  const marcos = o.eventos
    .filter((e) => MARCO[e.tipo])
    .map((e) => ({ t: e.em, label: e.tipo === "status" ? e.descricao.split(":")[0] : MARCO[e.tipo] }));

  const feitas = o.acoes.filter((a) => a.status !== "pendente").length;
  const encerrada = o.status === "encerrada";

  return (
    <>
      <nav aria-label="Caminho" className="sr-small">
        <Link href="/painel/ocorrencias">Ocorrências</Link> /
      </nav>
      <header className={`sr-incident-head sr-incident-${o.nivel}`}>
        <div>
          <h1>{o.titulo}</h1>
          <p className="sr-incident-meta">
            <LevelBadge level={o.nivel} />
            <span className={`sr-status-pill sr-status-pill-${o.status}`}>{STATUS_LABEL[o.status]}</span>
          </p>
          <p className="sr-muted sr-small">
            {o.municipio.nome} ({o.municipio.uf}) · aberta em {dateTime(o.aberta_em)}{" "}
            {o.automatica ? "pelo sistema" : o.aberta_por ? `por ${o.aberta_por}` : ""}
            {o.encerrada_em ? ` · encerrada em ${dateTime(o.encerrada_em)}` : ""}
          </p>
          {o.setores.total > 0 && (
            <p className="sr-small">
              {num(o.setores.total)}{" "}
              {o.setores.total === 1 ? "setor de risco envolvido" : "setores de risco envolvidos"},{" "}
              {compact(o.setores.pessoas)} pessoas
            </p>
          )}
          {o.resumo && <p className="sr-small">Resumo: {o.resumo}</p>}
        </div>
        <Link href={`/painel/sala?m=${o.municipio.slug}`} className="sr-button sr-button-ghost">
          Ver no mapa
        </Link>
      </header>

      {chuva && chuva.estacao && (
        <section className="sr-card" aria-labelledby="chuva-ocorrencia">
          <h2 id="chuva-ocorrencia">Chuva durante a ocorrência</h2>
          <p className="sr-muted sr-small">
            {chuva.resolucao === "dia" ? "Por dia" : "Hora a hora"}, desde 24 h antes da abertura
            {o.encerrada_em ? " até o encerramento" : " até agora"}. Estação{" "}
            {chuva.estacao.nome ?? chuva.estacao.codigo} ({chuva.estacao.provedor.toUpperCase()}), a mais chuvosa do
            município no período. As linhas tracejadas são os momentos da linha do tempo.
          </p>
          <RainChart
            pontos={chuva.pontos}
            resolucao={chuva.resolucao}
            marcos={marcos}
            label={`Chuva em ${o.municipio.nome} durante a ocorrência`}
          />
        </section>
      )}

      <div className="sr-incident-grid">
        <div className="sr-incident-col">
          <section className="sr-card" aria-labelledby="checklist">
            <div className="sr-row">
              <h2 id="checklist">Checklist do plano</h2>
              {o.acoes.length > 0 && (
                <span className="sr-small sr-muted">
                  {feitas} de {o.acoes.length} resolvidas
                </span>
              )}
            </div>
            {o.acoes.length > 0 && (
              <div
                className="sr-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={o.acoes.length}
                aria-valuenow={feitas}
                aria-label="Ações resolvidas"
              >
                <span style={{ width: `${(100 * feitas) / o.acoes.length}%` }} />
              </div>
            )}
            {o.acoes.length === 0 ? (
              <p className="sr-muted">
                Nenhuma ação. Escreva o <Link href="/painel/plano">plano de contingência</Link> para que as próximas
                ocorrências já venham com o checklist.
              </p>
            ) : (
              NIVEIS.filter((n) => o.acoes.some((a) => a.nivel === n)).map((n) => (
                <div key={n} className="sr-checklist-group">
                  <h3 className="sr-small">
                    {LEVEL_META[n].shape} {LEVEL_META[n].label}
                  </h3>
                  <ul className="sr-checklist">
                    {o.acoes
                      .filter((a) => a.nivel === n)
                      .map((a) => (
                        <li key={a.id} className={`sr-check-item is-${a.status}`}>
                          <span className="sr-check-mark" aria-hidden="true">
                            {a.status === "feito" ? "✓" : a.status === "nao_aplica" ? "–" : ""}
                          </span>
                          <span className="sr-check-text">
                            {a.texto}
                            {a.status !== "pendente" && (
                              <span className="sr-small sr-muted">
                                {" "}
                                · {a.status === "feito" ? "feito" : "não se aplica"}
                                {a.feito_por ? ` por ${a.feito_por}` : ""} em {dateTime(a.feito_em)}
                              </span>
                            )}
                          </span>
                          {o.pode_marcar && !encerrada && (
                            <form action={marcarAcao} className="sr-check-actions">
                              <input type="hidden" name="acao" value={a.id} />
                              <input type="hidden" name="incidente" value={o.id} />
                              {a.status === "pendente" ? (
                                <>
                                  <button type="submit" name="status" value="feito" className="sr-button sr-button-sm">
                                    Feito
                                  </button>
                                  <button
                                    type="submit"
                                    name="status"
                                    value="nao_aplica"
                                    className="sr-link-button sr-small"
                                  >
                                    Não se aplica
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="submit"
                                  name="status"
                                  value="pendente"
                                  className="sr-link-button sr-small"
                                >
                                  Desfazer
                                </button>
                              )}
                            </form>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              ))
            )}
          </section>

          {!encerrada && (
            <section className="sr-card" aria-labelledby="anotar">
              <h2 id="anotar">Anotar</h2>
              <ActionForm action={anotar} submit="Registrar na linha do tempo" pending="Registrando…">
                <input type="hidden" name="id" value={o.id} />
                <label>
                  <span className="sr-visually-hidden">Anotação</span>
                  <textarea
                    name="texto"
                    rows={3}
                    required
                    placeholder="Ex.: Equipe chegou ao bairro; 3 famílias levadas ao abrigo"
                  />
                </label>
              </ActionForm>
            </section>
          )}

          {o.pode_editar && (
            <section className="sr-card" aria-labelledby="situacao">
              <h2 id="situacao">{encerrada ? "Reabrir" : "Situação"}</h2>
              {encerrada ? (
                <ActionForm action={mudarOcorrencia} submit="Reabrir ocorrência">
                  <input type="hidden" name="id" value={o.id} />
                  <input type="hidden" name="status" value="aberta" />
                </ActionForm>
              ) : (
                <>
                  <ActionForm action={mudarOcorrencia} submit="Mudar o nível" ghost className="sr-form sr-form-inline">
                    <input type="hidden" name="id" value={o.id} />
                    <label>
                      Nível
                      <select name="nivel" defaultValue={o.nivel === "normal" ? "atencao" : o.nivel}>
                        {NIVEIS.map((n) => (
                          <option key={n} value={n}>
                            {LEVEL_META[n].label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ActionForm>
                  <ActionForm action={mudarOcorrencia} submit="Encerrar ocorrência" pending="Encerrando…" ghost>
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="status" value="encerrada" />
                    <label>
                      <span>
                        Resumo do encerramento <span className="sr-muted">(opcional)</span>
                      </span>
                      <textarea name="resumo" rows={2} placeholder="Ex.: Chuva parou, moradores voltaram para casa" />
                    </label>
                  </ActionForm>
                </>
              )}
            </section>
          )}
        </div>

        <section className="sr-card sr-incident-col" aria-labelledby="linha">
          <h2 id="linha">Linha do tempo</h2>
          <ol className="sr-timeline-v">
            {o.eventos.map((e) => (
              <li key={e.id} className={`sr-tl sr-tl-${e.tipo}`}>
                <time dateTime={e.em} className="sr-small sr-muted">
                  {dateTime(e.em)}
                </time>
                <p>
                  {e.descricao}
                  {e.autor && <span className="sr-small sr-muted"> · {e.autor}</span>}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
