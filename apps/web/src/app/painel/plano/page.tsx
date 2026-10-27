import { LEVEL_HINT } from "@saracura/core";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { dateTime } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import { PLANO_MODELO } from "@/lib/plano-modelo";
import type { OrgPlan } from "@/lib/types";
import { salvarPlano } from "../actions";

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
            Escreva as ações do plano da sua Defesa Civil, uma por linha. Quando uma ocorrência abre ou sobe de nível,
            essas ações viram o checklist da equipe, e cada item marcado entra na linha do tempo.
          </p>
        </div>
      </header>

      {!p.pode_editar && <p className="sr-note">Só admin ou coordenação podem mudar o plano.</p>}

      <div className="sr-plan-grid">
        {p.niveis.map((n) => {
          const vazio = n.itens.length === 0;
          return (
            <section key={n.nivel} className="sr-card sr-plan" aria-labelledby={`plano-${n.nivel}`}>
              <h2 id={`plano-${n.nivel}`}>
                <LevelBadge level={n.nivel} />
              </h2>
              <p className="sr-small sr-muted">{LEVEL_HINT[n.nivel]}</p>
              <ActionForm action={salvarPlano} submit="Salvar" readOnly={!p.pode_editar}>
                <input type="hidden" name="org" value={org.id} />
                <input type="hidden" name="nivel" value={n.nivel} />
                <label>
                  <span className="sr-visually-hidden">Ações para o nível {n.nivel}, uma por linha</span>
                  <textarea
                    name="itens"
                    rows={Math.max(6, n.itens.length + 2)}
                    defaultValue={n.itens.map((i) => i.texto).join("\n")}
                    placeholder={PLANO_MODELO[n.nivel].join("\n")}
                    readOnly={!p.pode_editar}
                  />
                </label>
                <p className="sr-small sr-muted">
                  {vazio
                    ? "Vazio. O texto cinza é uma sugestão: use o botão abaixo para começar por ela."
                    : `${n.itens.length} ${n.itens.length === 1 ? "ação" : "ações"} · salvo em ${dateTime(n.atualizado_em)}`}
                </p>
              </ActionForm>
              {vazio && p.pode_editar && (
                <ActionForm action={salvarPlano} submit="Usar a sugestão" ghost className="sr-form sr-form-inline">
                  <input type="hidden" name="org" value={org.id} />
                  <input type="hidden" name="nivel" value={n.nivel} />
                  <input type="hidden" name="itens" value={PLANO_MODELO[n.nivel].join("\n")} />
                </ActionForm>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
