import type { Metadata } from "next";
import { Suspense } from "react";
import { PainelNav } from "@/components/painel-nav";
import { getMyOrgs, pickOrg, requireUser, userClient } from "@/lib/auth";
import { ORG_KIND_LABEL, ROLE_LABEL } from "@/lib/roles";
import { sair } from "../entrar/actions";
import { trocarCliente } from "./actions";

export const metadata: Metadata = { title: { default: "Painel", template: "%s · Painel · Saracura" }, robots: { index: false } };

export default function PainelLayout({ children }: LayoutProps<"/painel">) {
  return (
    <div className="sr-painel">
      <aside className="sr-painel-side">
        <Suspense fallback={<div className="sr-painel-account sr-muted sr-small">Carregando…</div>}>
          <Account />
        </Suspense>
        <PainelNav />
      </aside>
      <div className="sr-painel-main">{children}</div>
    </div>
  );
}

async function Account() {
  const user = await requireUser();
  const orgs = await getMyOrgs(await userClient());
  const org = await pickOrg(orgs);
  return (
    <div className="sr-painel-account">
      {org ? (
        orgs.length > 1 ? (
          <form action={trocarCliente} className="sr-org-switch">
            <label className="sr-small sr-muted" htmlFor="org">
              Cliente
            </label>
            <select id="org" name="org" defaultValue={org.id}>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
            <button type="submit" className="sr-button sr-button-ghost sr-button-sm">
              Trocar
            </button>
          </form>
        ) : (
          <p className="sr-org-name">
            <strong>{org.nome}</strong>
            <span className="sr-small sr-muted">{ORG_KIND_LABEL[org.kind] ?? org.kind}</span>
          </p>
        )
      ) : null}
      <p className="sr-small sr-muted sr-account-email">
        {user.email}
        {org ? ` · ${ROLE_LABEL[org.role]}` : ""}
      </p>
      <form action={sair}>
        <button type="submit" className="sr-link-button sr-small">
          Sair
        </button>
      </form>
    </div>
  );
}
