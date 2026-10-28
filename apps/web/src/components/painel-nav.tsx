"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS = [
  {
    label: "Acompanhar",
    items: [
      { href: "/painel", label: "Início", exact: true },
      { href: "/painel/sala", label: "Sala de situação" },
      { href: "/painel/ocorrencias", label: "Ocorrências" },
    ],
  },
  {
    label: "Preparar",
    items: [
      { href: "/painel/alertas", label: "Alertas" },
      { href: "/painel/plano", label: "Plano de contingência" },
      { href: "/painel/locais", label: "Locais e abrigos" },
      { href: "/painel/contatos", label: "Quem recebe os avisos" },
      { href: "/painel/equipe", label: "Equipe" },
    ],
  },
] as const;

export function PainelNav() {
  return <PainelNavLinks path={usePathname()} />;
}

/** Links da navegação; sem caminho (fallback enquanto a rota carrega) nenhum item fica marcado. */
export function PainelNavLinks({ path }: { path: string }) {
  const active = (href: string, exact?: boolean) =>
    exact ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <nav aria-label="Painel" className="sr-app-nav">
      {GROUPS.map((g) => (
        <div key={g.label} className="sr-app-nav-group">
          <p className="sr-app-nav-label">{g.label}</p>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active(i.href, "exact" in i ? i.exact : false) ? "page" : undefined}
            >
              {i.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
