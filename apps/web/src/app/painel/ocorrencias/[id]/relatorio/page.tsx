import { LEVEL_META } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AiSummary } from "@/components/ai-summary";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { PrintButton } from "@/components/print-button";
import { RainChart } from "@/components/rain-chart";
import { getMunicipality, getRainBetween } from "@/lib/data";
import { compact, dateTime, mm, num } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/incidents";
import { painelContext, rpc } from "@/lib/painel";
import type { IncidentDetail, ThresholdLevel } from "@/lib/types";

export const metadata: Metadata = { title: "Relatório da ocorrência" };

const NIVEIS: ThresholdLevel[] = ["atencao", "alerta", "alerta_maximo"];
const MARCO: Record<string, string> = { aberta: "Aberta", nivel_alterado: "Nível mudou", status: "Status" };
const SITUACAO_ACAO = { feito: "Feito", nao_aplica: "Não se aplica", pendente: "Pendente" } as const;
const dataLonga = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

/** "2 dias e 5 h", "3 h e 20 min", "45 min". */
function duracao(de: string, ate: string) {
  const min = Math.max(0, Math.round((Date.parse(ate) - Date.parse(de)) / 60_000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} ${d === 1 ? "dia" : "dias"}${h ? ` e ${h} h` : ""}`;
  if (h > 0) return `${h} h${m ? ` e ${m} min` : ""}`;
  return `${m} min`;
}

export default function RelatorioPage(props: PageProps<"/painel/ocorrencias/[id]/relatorio">) {
  return (
    <Suspense fallback={<p className="sr-muted">Montando o relatório…</p>}>
      <Relatorio params={props.params} />
    </Suspense>
  );
}

/**
 * Relatório pós-evento: tudo o que a ocorrência registrou, numa página feita para imprimir ou salvar em PDF
 * (a impressão esconde o menu do painel). Serve para anexar ao processo, mandar ao secretário ou à
 * Defesa Civil estadual.
 */
async function Relatorio({ params }: Pick<PageProps<"/painel/ocorrencias/[id]/relatorio">, "params">) {
  const { id } = await params;
  const { db, user, orgs } = await painelContext(`/painel/ocorrencias/${id}/relatorio`);
  const o = /^[0-9a-f-]{36}$/i.test(id) ? await rpc<IncidentDetail>(db, "incident_detail", { p_id: id }) : null;
  if (!o) notFound();

  const geradoEm = new Date().toISOString();
  const fim = o.encerrada_em ?? geradoEm;
  const org = orgs.find((x) => x.id === o.org_id);
  const mun = await getMunicipality(o.municipio.slug);
  const chuva = mun ? await getRainBetween(mun.ibge_code, o.aberta_em, o.encerrada_em) : null;
  const leituras = (chuva?.pontos ?? []).map((p) => p.mm).filter((v): v is number => v != null);
  const chuvaTotal = leituras.length ? leituras.reduce((a, b) => a + b, 0) : null;
  const chuvaMax = leituras.length ? Math.max(...leituras) : null;
  const marcos = o.eventos
    .filter((e) => MARCO[e.tipo])
    .map((e) => ({ t: e.em, label: e.tipo === "status" ? e.descricao.split(":")[0] : MARCO[e.tipo] }));

  const fotos = o.fotos ?? [];
  const { data: assinadas } = fotos.length
    ? await db.storage.from("ocorrencias").createSignedUrls(
        fotos.map((f) => f.path),
        3600,
      )
    : { data: [] };
  const url = new Map(fotos.map((f, i) => [f.id, assinadas?.[i]?.signedUrl ?? null]));

  const feitas = o.acoes.filter((a) => a.status === "feito").length;
  const naoAplica = o.acoes.filter((a) => a.status === "nao_aplica").length;
  const notas = o.eventos.filter((e) => e.tipo === "nota").length;
  const linha = [...o.eventos].sort((a, b) => a.em.localeCompare(b.em) || a.id - b.id);
  const textoAcao = new Map(o.acoes.map((a) => [a.id, a.texto]));

  return (
    <article className="sr-report">
      <div className="sr-report-bar sr-no-print">
        <Link href={`/painel/ocorrencias/${o.id}`} className="sr-small">
          Voltar à ocorrência
        </Link>
        <PrintButton />
      </div>

      <header className={`sr-report-head sr-incident-head sr-incident-${o.nivel}`}>
        <p className="sr-eyebrow">Relatório da ocorrência{org ? ` · ${org.nome}` : ""}</p>
        <h1>{o.titulo}</h1>
        <p className="sr-incident-meta">
          <LevelBadge level={o.nivel} />
          <span className={`sr-status-pill sr-status-pill-${o.status}`}>{STATUS_LABEL[o.status]}</span>
        </p>
        <dl className="sr-report-facts">
          <div>
            <dt>Município</dt>
            <dd>
              {o.municipio.nome} ({o.municipio.uf})
            </dd>
          </div>
          <div>
            <dt>Aberta em</dt>
            <dd>
              {dateTime(o.aberta_em)} {o.automatica ? "pelo sistema" : o.aberta_por ? `por ${o.aberta_por}` : ""}
            </dd>
          </div>
          <div>
            <dt>Encerrada em</dt>
            <dd>{o.encerrada_em ? dateTime(o.encerrada_em) : "em andamento"}</dd>
          </div>
          <div>
            <dt>Duração</dt>
            <dd>
              {duracao(o.aberta_em, fim)}
              {o.encerrada_em ? "" : " até agora"}
            </dd>
          </div>
        </dl>
        {o.resumo && (
          <p>
            <strong>Resumo do encerramento:</strong> {o.resumo}
          </p>
        )}
      </header>

      <section className="sr-report-section" aria-labelledby="numeros">
        <h2 id="numeros">Em números</h2>
        <div className="sr-kpis">
          <Kpi
            label="Setores de risco"
            value={num(o.setores.total)}
            note={o.setores.total ? `${compact(o.setores.pessoas)} pessoas nesses setores` : "nenhum ligado"}
          />
          <Kpi
            label="Ações do plano"
            value={o.acoes.length ? `${feitas} de ${o.acoes.length}` : "—"}
            note={o.acoes.length ? `feitas${naoAplica ? `; ${naoAplica} não se aplicam` : ""}` : "sem checklist"}
          />
          <Kpi label="Anotações" value={num(notas)} note="na linha do tempo" />
          <Kpi label="Fotos" value={num(fotos.length)} />
          {chuvaTotal != null && (
            <Kpi
              label="Chuva no período"
              value={mm(chuvaTotal)}
              note={`maior ${chuva?.resolucao === "dia" ? "em um dia" : "em uma hora"}: ${mm(chuvaMax)}`}
            />
          )}
        </div>
      </section>

      {chuva && chuva.estacao && (
        <section className="sr-report-section sr-report-keep" aria-labelledby="chuva">
          <h2 id="chuva">Chuva</h2>
          <p className="sr-muted sr-small">
            {chuva.resolucao === "dia" ? "Por dia" : "Hora a hora"}, de 24 h antes da abertura
            {o.encerrada_em ? " até o encerramento" : " até a geração do relatório"}. Estação{" "}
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

      {(o.resumos_ia?.length ?? 0) > 0 && (
        <section className="sr-report-section sr-report-keep" aria-labelledby="resumo-ia">
          <h2 id="resumo-ia">Resumo da situação</h2>
          <AiSummary resumos={o.resumos_ia!} todos />
        </section>
      )}

      <section className="sr-report-section" aria-labelledby="acoes">
        <h2 id="acoes">Ações do plano de contingência</h2>
        {o.acoes.length === 0 ? (
          <p className="sr-muted">A ocorrência não teve checklist do plano.</p>
        ) : (
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th scope="col">Nível</th>
                  <th scope="col">Ação</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Quem e quando</th>
                </tr>
              </thead>
              <tbody>
                {NIVEIS.flatMap((n) =>
                  o.acoes
                    .filter((a) => a.nivel === n)
                    .map((a) => (
                      <tr key={a.id}>
                        <td>{LEVEL_META[n].label}</td>
                        <td>
                          {a.texto}
                          {a.nota && <span className="sr-small sr-muted"> · {a.nota}</span>}
                        </td>
                        <td>{SITUACAO_ACAO[a.status]}</td>
                        <td className="sr-small">
                          {a.status === "pendente" ? "—" : `${a.feito_por ?? "—"}, ${dateTime(a.feito_em)}`}
                        </td>
                      </tr>
                    )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sr-report-section" aria-labelledby="linha">
        <h2 id="linha">Linha do tempo</h2>
        <ol className="sr-report-timeline">
          {linha.map((e) => (
            <li key={e.id}>
              <time dateTime={e.em} className="sr-small sr-muted">
                {dateTime(e.em)}
              </time>
              <span>
                {e.descricao}
                {e.autor && <span className="sr-small sr-muted"> · {e.autor}</span>}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {fotos.length > 0 && (
        <section className="sr-report-section" aria-labelledby="fotos">
          <h2 id="fotos">Fotos</h2>
          <ul className="sr-report-photos">
            {fotos.map((f) => (
              <li key={f.id}>
                {url.get(f.id) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- link assinado do Storage
                  <img src={url.get(f.id)!} alt={f.legenda ?? "Foto da ocorrência"} />
                ) : (
                  <span className="sr-photo-missing sr-small sr-muted">Foto indisponível</span>
                )}
                <p className="sr-small">
                  {f.legenda && <>{f.legenda} · </>}
                  {f.acao && textoAcao.get(f.acao) && <>ação: {textoAcao.get(f.acao)} · </>}
                  <span className="sr-muted">
                    {dateTime(f.em)}
                    {f.autor ? ` · ${f.autor}` : ""}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="sr-report-foot sr-small sr-muted">
        <p>
          Gerado pelo Saracura em {dataLonga.format(new Date(geradoEm))}
          {user.email ? ` por ${user.email}` : ""}. Horários de Brasília.
        </p>
        <p>
          Chuva medida nas estações do Centro Nacional de Monitoramento e Alertas de Desastres Naturais (CEMADEN) e da
          Agência Nacional de Águas (ANA); setores de risco do Serviço Geológico do Brasil (SGB). Documento de apoio à
          gestão: não substitui os registros oficiais, como o Sistema Integrado de Informações sobre Desastres (S2iD).
        </p>
      </footer>
    </article>
  );
}
