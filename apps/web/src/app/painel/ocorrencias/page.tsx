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

      <section aria-labelledby="abertas" className="sr-block">
        <h2 id="abertas">Em andamento</h2>
        {abertas.length === 0 ? (
          <p className="sr-empty">Nenhuma ocorrência em andamento.</p>
        ) : (
          <ul className="sr-incident-list">
            {abertas.map((o) => (
              <li key={o.id} className={`sr-incident sr-incident-${o.nivel}`}>
                <Link href={`/painel/ocorrencias/${o.id}`} className="sr-incident-link">
                  <span className="sr-incident-title">{o.titulo}</span>
                  <span className="sr-incident-meta">
                    <LevelBadge level={o.nivel} />
                    <span className="sr-small sr-muted">
                      {STATUS_LABEL[o.status]} · {o.municipio} ({o.uf}) · desde {dateTime(o.aberta_em)}
                      {o.automatica ? " · aberta pelo sistema" : ""}
                    </span>
                  </span>
                  <span className="sr-small">
                    {o.acoes === 0
                      ? "Sem checklist (o plano de contingência está vazio)"
                      : o.pendentes === 0
                        ? `Checklist completo (${o.acoes} ações)`
                        : `${o.pendentes} de ${o.acoes} ações pendentes`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {d.pode_abrir && d.municipios.length > 0 && (
        <details className="sr-card sr-disclosure">
          <summary>
            <strong>Abrir ocorrência à mão</strong>
            <span className="sr-small sr-muted"> · deslizamento, alagamento ou chamado que não veio do alerta</span>
          </summary>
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
        </details>
      )}

      <section className="sr-card" aria-labelledby="encerradas">
        <h2 id="encerradas">Encerradas</h2>
        {encerradas.length === 0 ? (
          <p className="sr-muted">Nenhuma ainda.</p>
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
