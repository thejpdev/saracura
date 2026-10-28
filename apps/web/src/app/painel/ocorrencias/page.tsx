import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { dateTime } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/incidents";
import { painelContext, rpc } from "@/lib/painel";
import type { OrgIncidents } from "@/lib/types";
import { abrirOcorrencia } from "../actions";

export const metadata: Metadata = { title: "Ocorrências" };

/** "3 h", "2 dias" */
function desde(ts: string): string {
  const h = Math.max(0, (Date.now() - Date.parse(ts)) / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} dias`;
}

export default function OcorrenciasPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando as ocorrências…</p>}>
      <Ocorrencias />
    </Suspense>
  );
}

async function Ocorrencias() {
  const { db, org } = await painelContext("/painel/ocorrencias");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const d = await rpc<OrgIncidents>(db, "org_incidents", { p_org: org.id });
  if (!d)
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar as ocorrências agora.
      </p>
    );
  const abertas = d.ocorrencias.filter((o) => o.status !== "encerrada");
  const encerradas = d.ocorrencias.filter((o) => o.status === "encerrada");

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Ocorrências</p>
          <h1>Do alerta à ação</h1>
          <p className="sr-muted">
            Uma ocorrência abre sozinha quando um município chega ao nível escolhido em Alertas, ou à mão. Ela junta a
            linha do tempo, o checklist do plano de contingência e as anotações da equipe.
          </p>
        </div>
      </header>

      {d.pode_abrir && d.municipios.length > 0 && (
        <details className="sr-add">
          <summary className="sr-button">＋ Abrir ocorrência</summary>
          <div className="sr-add-panel">
            <h2>Nova ocorrência</h2>
            <p className="sr-small sr-muted">
              Para um deslizamento, alagamento ou chamado que não veio do alerta. O checklist do plano de contingência
              do nível escolhido entra junto.
            </p>
            <ActionForm
              action={abrirOcorrencia}
              submit="Abrir ocorrência"
              pending="Abrindo…"
              className="sr-form sr-form-grid"
            >
              <input type="hidden" name="org" value={org.id} />
              <label>
                O que aconteceu
                <input name="titulo" required placeholder="Ex.: Deslizamento na Rua das Flores" />
              </label>
              <label>
                Município
                <select name="ibge" defaultValue={d.municipios[0].ibge}>
                  {d.municipios.map((m) => (
                    <option key={m.ibge} value={m.ibge}>
                      {m.nome} ({m.uf})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nível
                <select name="nivel" defaultValue="alerta">
                  <option value="atencao">Atenção</option>
                  <option value="alerta">Alerta</option>
                  <option value="alerta_maximo">Alerta máximo</option>
                </select>
              </label>
            </ActionForm>
          </div>
        </details>
      )}

      <section aria-labelledby="abertas" className="sr-block">
        <h2 id="abertas">
          Em andamento <span className="sr-count">{abertas.length}</span>
        </h2>
        {abertas.length === 0 ? (
          <p className="sr-empty">Nenhuma ocorrência em andamento.</p>
        ) : (
          <ul className="sr-incident-list">
            {abertas.map((o) => {
              const feitas = o.acoes - o.pendentes;
              return (
                <li key={o.id} className={`sr-incident sr-incident-${o.nivel}`}>
                  <Link href={`/painel/ocorrencias/${o.id}`} className="sr-incident-link">
                    <span className="sr-incident-top">
                      <span className="sr-incident-title">{o.titulo}</span>
                      <LevelBadge level={o.nivel} />
                    </span>
                    <span className="sr-small sr-muted">
                      {o.municipio} ({o.uf}) · aberta há {desde(o.aberta_em)}
                      {o.automatica ? " pelo sistema" : ""} · {STATUS_LABEL[o.status].toLowerCase()}
                    </span>
                    {o.acoes === 0 ? (
                      <span className="sr-small sr-muted">Sem checklist: o plano de contingência está vazio.</span>
                    ) : (
                      <span className="sr-incident-progress">
                        <span className="sr-progress" aria-hidden="true">
                          <span style={{ width: `${(100 * feitas) / o.acoes}%` }} />
                        </span>
                        <span className="sr-small">
                          {o.pendentes === 0 ? `Checklist completo` : `${feitas} de ${o.acoes} ações feitas`}
                        </span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="sr-card sr-list-card" aria-labelledby="encerradas">
        <div className="sr-list-head">
          <h2 id="encerradas">
            Encerradas <span className="sr-count">{encerradas.length}</span>
          </h2>
        </div>
        {encerradas.length === 0 ? (
          <p className="sr-list-empty">Nenhuma ainda.</p>
        ) : (
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th>Ocorrência</th>
                  <th>Nível</th>
                  <th>Aberta</th>
                  <th>Encerrada</th>
                  <th className="sr-num">Ações feitas</th>
                </tr>
              </thead>
              <tbody>
                {encerradas.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/painel/ocorrencias/${o.id}`}>{o.titulo}</Link>
                      <span className="sr-muted sr-small"> · {o.municipio}</span>
                    </td>
                    <td>
                      <LevelBadge level={o.nivel} />
                    </td>
                    <td>{dateTime(o.aberta_em)}</td>
                    <td>{dateTime(o.encerrada_em)}</td>
                    <td className="sr-num">
                      {o.acoes - o.pendentes} de {o.acoes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
