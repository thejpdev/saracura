import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteForm, MemberControls } from "@/components/team-forms";
import { getMyOrgs, pickOrg, requireUser, userClient } from "@/lib/auth";
import { dateTime } from "@/lib/format";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/roles";
import type { MemberRole, OrgMember } from "@/lib/types";

export const metadata: Metadata = { title: "Equipe" };

export default function EquipePage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando a equipe…</p>}>
      <Equipe />
    </Suspense>
  );
}

async function Equipe() {
  const user = await requireUser("/painel/equipe");
  const db = await userClient();
  const org = await pickOrg(await getMyOrgs(db));
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;

  const { data, error } = await db.rpc("org_members", { p_org: org.id });
  if (error) console.error(error);
  const members = (data ?? []) as OrgMember[];
  const isAdmin = org.role === "admin";

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Equipe</p>
          <h1>Quem usa o painel de {org.nome}</h1>
          <p className="sr-muted">
            {isAdmin
              ? "Convide pessoas por e-mail e escolha o que cada uma pode fazer. Toda mudança fica registrada."
              : "Só administradores convidam, removem pessoas ou mudam papéis. Para sair da equipe, peça a um administrador."}
          </p>
        </div>
      </header>

      {isAdmin && (
        <section className="sr-card" aria-labelledby="convidar">
          <h2 id="convidar">Convidar pessoa</h2>
          <p className="sr-muted sr-small">
            A pessoa recebe um e-mail com um link para criar a senha. Se já tiver conta no Saracura, entra direto na
            equipe.
          </p>
          <InviteForm orgId={org.id} />
        </section>
      )}

      <section className="sr-card" aria-labelledby="pessoas">
        <h2 id="pessoas">
          {members.length} {members.length === 1 ? "pessoa" : "pessoas"}
        </h2>
        <div className="sr-table-wrap">
          <table className="sr-table">
            <thead>
              <tr>
                <th>E-mail</th>
                <th>Papel</th>
                <th>Último acesso</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id}>
                  <td>
                    {m.email}
                    {m.user_id === user.id && <span className="sr-muted"> (você)</span>}
                  </td>
                  <td>
                    {isAdmin ? (
                      <MemberControls
                        orgId={org.id}
                        userId={m.user_id}
                        role={m.role}
                        email={m.email}
                        self={m.user_id === user.id}
                      />
                    ) : (
                      ROLE_LABEL[m.role]
                    )}
                  </td>
                  <td>{m.pendente ? <span className="sr-muted">convite pendente</span> : dateTime(m.ultimo_acesso)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sr-card" aria-labelledby="papeis">
        <h2 id="papeis">O que cada papel pode fazer</h2>
        <p className="sr-small sr-muted">
          Para evitar acidentes, ninguém muda o próprio papel, e o cliente sempre fica com pelo menos um administrador.
        </p>
        <dl className="sr-dl sr-dl-roles">
          {(Object.keys(ROLE_LABEL) as MemberRole[]).map((r) => (
            <div key={r}>
              <dt>{ROLE_LABEL[r]}</dt>
              <dd>{ROLE_HINT[r]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
