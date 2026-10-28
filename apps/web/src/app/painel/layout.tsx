import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConfirmButton } from "@/components/modal";
import { NavIcon, NavToggle, PainelNav, PainelNavLinks } from "@/components/painel-nav";
import { getMyOrgs, pickOrg, requireUser, userClient } from "@/lib/auth";
import { ORG_KIND_LABEL, ROLE_LABEL } from "@/lib/roles";
import { sair } from "../(site)/entrar/actions";
import { trocarCliente } from "./actions";

export const metadata: Metadata = {
  title: { default: "Painel", template: "%s · Painel · Saracura" },
  robots: { index: false },
};

// Roda antes da pintura: aplica o menu recolhido salvo, para ele não "pular" ao carregar (chave do NavToggle).
const NAV_SCRIPT = `try{if(localStorage.getItem("sr-nav")==="mini")document.currentScript.parentElement.setAttribute("data-nav-mini","")}catch(e){}`;

/** Área logada: barra própria (cliente e conta), navegação interna e nenhum menu do site público. */
export default function PainelLayout({ children }: LayoutProps<"/painel">) {
  return (
    <div className="sr-app" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: NAV_SCRIPT }} />
      <a href="#conteudo" className="sr-skip">
        Pular para o conteúdo
      </a>
      <header className="sr-app-top">
        <Link href="/painel" className="sr-logo">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2c3 4.5 6 8 6 11.5A6 6 0 0 1 6 13.5C6 10 9 6.5 12 2z" fill="var(--sr-brand-500)" />
          </svg>
          Saracura
          <span className="sr-app-tag">Painel</span>
        </Link>
        <Suspense fallback={<span className="sr-muted sr-small">Carregando…</span>}>
          <Account />
        </Suspense>
      </header>
      <div className="sr-app-body">
        <aside className="sr-app-side">
          <Suspense fallback={<PainelNavLinks path="" />}>
            <PainelNav />
          </Suspense>
          <div className="sr-app-side-foot">
            <Link href="/" className="sr-app-public sr-small" title="Ver o site público">
              <NavIcon name="site" />
              <span className="sr-nav-text">Ver o site público</span>
            </Link>
            <NavToggle />
          </div>
        </aside>
        <main className="sr-app-main" id="conteudo">
          {children}
        </main>
      </div>
    </div>
  );
}

async function Account() {
  const user = await requireUser();
  const orgs = await getMyOrgs(await userClient());
  const org = await pickOrg(orgs);
  return (
    <div className="sr-app-account">
      {org &&
        (orgs.length > 1 ? (
          <form action={trocarCliente} className="sr-org-switch">
            <label className="sr-visually-hidden" htmlFor="org">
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
          <p className="sr-app-org">
            <strong>{org.nome}</strong>
            <span className="sr-small sr-muted">{ORG_KIND_LABEL[org.kind] ?? org.kind}</span>
          </p>
        ))}
      <details className="sr-menu">
        <summary aria-label={`Conta de ${user.email}`}>
          <span className="sr-avatar" aria-hidden="true">
            {(user.email ?? "?").slice(0, 1).toUpperCase()}
          </span>
        </summary>
        <div className="sr-menu-panel">
          <p className="sr-small">
            <strong className="sr-break">{user.email}</strong>
            {org && <span className="sr-muted"> · {ROLE_LABEL[org.role]}</span>}
          </p>
          <Link href="/entrar/definir-senha" className="sr-small">
            Trocar minha senha
          </Link>
          <form action={sair}>
            <ConfirmButton
              className="sr-link-button sr-small"
              confirma={{
                titulo: "Sair da sua conta?",
                mensagem: "Para voltar ao painel, você vai precisar entrar de novo com e-mail e senha.",
                botao: "Sair",
              }}
            >
              Sair
            </ConfirmButton>
          </form>
        </div>
      </details>
    </div>
  );
}
