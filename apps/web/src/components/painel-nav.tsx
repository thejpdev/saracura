"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

/** Traços dos ícones (24×24, linha), um por item do menu. */
const ICON = {
  inicio: "M3.5 11 12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5",
  sala: "M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4zM9 4v14M15 6v14",
  ocorrencias: "M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1",
  alertas: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2zM10 20.5a2 2 0 0 0 4 0",
  notificacoes: "M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM10.5 18.5h3M12 7.5v3.5M12 13.5v.1",
  plano: "M9 5h10M9 12h10M9 19h10M4.5 4.5l1 1 2-2M4.5 11.5l1 1 2-2M4.5 18.5l1 1 2-2",
  locais: "M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z",
  contatos: "M4 5.5h16v11H8.5L4 20V5.5zM8 10h8M8 13h5",
  equipe:
    "M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zM3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M16 11.2a2.8 2.8 0 1 0-.9-5.5M17.5 14.6c1.7.6 2.8 2.3 3 4.9",
  campanha: "M4 10v4h3l7 4V6L7 10H4zM17.5 9a4 4 0 0 1 0 6M7 14l1 5h2.5l-1-4.2",
  site: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  recolher: "M15 6l-6 6 6 6",
} as const;

const GROUPS = [
  {
    label: "Acompanhar",
    items: [
      { href: "/painel", label: "Início", icon: "inicio", exact: true },
      { href: "/painel/sala", label: "Sala de situação", icon: "sala" },
      { href: "/painel/ocorrencias", label: "Ocorrências", icon: "ocorrencias" },
    ],
  },
  {
    label: "Preparar",
    items: [
      { href: "/painel/alertas", label: "Alertas", icon: "alertas" },
      { href: "/painel/plano", label: "Plano de contingência", icon: "plano" },
      { href: "/painel/locais", label: "Locais e abrigos", icon: "locais" },
      { href: "/painel/campanha", label: "Material de campanha", icon: "campanha" },
      { href: "/painel/contatos", label: "Quem recebe os avisos", icon: "contatos" },
      { href: "/painel/notificacoes", label: "Notificações no aparelho", icon: "notificacoes" },
      { href: "/painel/equipe", label: "Equipe", icon: "equipe" },
    ],
  },
] as const;

export function NavIcon({ name }: { name: keyof typeof ICON }) {
  return (
    <svg
      className="sr-nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={ICON[name]} />
    </svg>
  );
}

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
          <p className="sr-app-nav-label">
            <span>{g.label}</span>
          </p>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              title={i.label}
              aria-current={active(i.href, "exact" in i ? i.exact : false) ? "page" : undefined}
            >
              <NavIcon name={i.icon} />
              <span className="sr-nav-text">{i.label}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Mesma chave do script do layout raiz (app/layout.tsx). */
const CHAVE = "sr-nav";
const EVENTO = "sr-nav";
const aplicar = (mini: boolean) => {
  document.documentElement.toggleAttribute("data-nav-mini", mini);
  window.dispatchEvent(new Event(EVENTO));
};

/**
 * Recolhe o menu (só ícones) ou expande (ícones e nomes). A escolha fica no navegador; um script no layout já
 * aplica antes de a página aparecer, para o menu não "pular" ao carregar.
 */
export function NavToggle() {
  const mini = useSyncExternalStore(
    (cb) => {
      window.addEventListener(EVENTO, cb);
      return () => window.removeEventListener(EVENTO, cb);
    },
    () => document.documentElement.hasAttribute("data-nav-mini"),
    () => false,
  );
  // Ao entrar no painel por navegação (sem o script do layout rodar), aplica a escolha salva.
  useEffect(() => {
    let salvo = false;
    try {
      salvo = localStorage.getItem(CHAVE) === "mini";
    } catch {}
    aplicar(salvo);
  }, []);
  const trocar = () => {
    aplicar(!mini);
    try {
      localStorage.setItem(CHAVE, mini ? "full" : "mini");
    } catch {}
  };
  return (
    <button
      type="button"
      className="sr-nav-toggle"
      onClick={trocar}
      aria-expanded={!mini}
      aria-label={mini ? "Expandir o menu" : "Recolher o menu"}
      title={mini ? "Expandir o menu" : "Recolher o menu"}
    >
      <NavIcon name="recolher" />
      <span className="sr-nav-text">Recolher menu</span>
    </button>
  );
}
