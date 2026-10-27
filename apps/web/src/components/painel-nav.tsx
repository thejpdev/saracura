"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/painel", label: "Início" },
  { href: "/painel/sala", label: "Sala de situação" },
  { href: "/painel/equipe", label: "Equipe" },
] as const;

const EM_BREVE = ["Alertas por setor", "Ocorrências", "Plano de contingência", "Relatórios"];

export function PainelNav() {
  const path = usePathname();
  return (
    <nav aria-label="Painel" className="sr-painel-nav">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path === i.href ? "page" : undefined}>
          {i.label}
        </Link>
      ))}
      <p className="sr-painel-nav-sep">Em breve</p>
      {EM_BREVE.map((l) => (
        <span key={l} className="sr-painel-nav-soon" aria-disabled="true">
          {l}
        </span>
      ))}
    </nav>
  );
}
