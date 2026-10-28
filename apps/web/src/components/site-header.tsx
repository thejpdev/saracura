import Link from "next/link";
import { Suspense } from "react";
import { AccountLink } from "./account-link";

export function SiteHeader() {
  return (
    <header className="sr-header">
      <Link href="/" className="sr-logo">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2c3 4.5 6 8 6 11.5A6 6 0 0 1 6 13.5C6 10 9 6.5 12 2z" fill="var(--sr-brand-500)" />
        </svg>
        Saracura
      </Link>
      <nav aria-label="Principal" className="sr-nav">
        <Link href="/">Brasil agora</Link>
        <Link href="/fontes">Fontes</Link>
        <Link href="/metodologia">Como calculamos</Link>
        <Link href="/novidades">Novidades</Link>
        <Link href="/para-empresas">Para empresas</Link>
        <Suspense fallback={<Link href="/entrar">Entrar</Link>}>
          <AccountLink />
        </Suspense>
        <Link href="/para-prefeituras" className="sr-button sr-button-sm">
          Para prefeituras
        </Link>
      </nav>
    </header>
  );
}
