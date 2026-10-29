import Link from "next/link";
import { LogoMark } from "./logo";
import { Suspense } from "react";
import { AccountLink } from "./account-link";

export function SiteHeader() {
  return (
    <header className="sr-header">
      <Link href="/" className="sr-logo">
        <LogoMark size={26} />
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
