import { LEVEL_HINT } from "@saracura/core";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LevelBadge } from "@/components/level-badge";
import { PlanEditor } from "@/components/plan-editor";
import { dateTime } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import { PLANO_MODELO } from "@/lib/plano-modelo";
import type { OrgPlan } from "@/lib/types";

export const metadata: Metadata = { title: "Plano de contingência" };

export default function PlanoPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando o plano…</p>}>
      <Plano />
    </Suspense>
  );
}

async function Plano() {
  const { db, org } = await painelContext("/painel/plano");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const p = await rpc<OrgPlan>(db, "org_plan", { p_org: org.id });
  if (!p)
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar o plano agora.
      </p>
    );

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Plano de contingência</p>
          <h1>O que fazer em cada nível</h1>
          <p className="sr-muted">
            Liste as ações do plano da sua Defesa Civil para cada nível. Quando uma ocorrência abre ou sobe de nível,
            essas ações viram o checklist da equipe, e cada item marcado entra na linha do tempo.
          </p>
        </div>
      </header>

      {!p.pode_editar && <p className="sr-note">Só admin ou coordenação podem mudar o plano.</p>}

      <div className="sr-plan-grid">
        {p.niveis.map((n) => (
          <section key={n.nivel} className={`sr-card sr-plan sr-plan-${n.nivel}`} aria-labelledby={`plano-${n.nivel}`}>
            <header className="sr-plan-head">
              <h2 id={`plano-${n.nivel}`}>
                <LevelBadge level={n.nivel} />
              </h2>
              <p className="sr-small sr-muted">{LEVEL_HINT[n.nivel]}</p>
            </header>
            <PlanEditor
              org={org.id}
              nivel={n.nivel}
              inicial={n.itens.map((i) => i.texto)}
              sugestao={PLANO_MODELO[n.nivel]}
              podeEditar={p.pode_editar}
              rodape={
                n.itens.length
                  ? `${n.itens.length} ${n.itens.length === 1 ? "ação" : "ações"} · salvo em ${dateTime(n.atualizado_em)}`
                  : "Ainda não salvo."
              }
            />
          </section>
        ))}
      </div>
    </>
  );
}
