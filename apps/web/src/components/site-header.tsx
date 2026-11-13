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
        <Link href="/agora">Acontecendo agora</Link>
        <Link href="/el-nino">El Niño</Link>
        <Link href="/fontes">Fontes</Link>
        <Link href="/metodologia">Como calculamos</Link>
        <Link href="/novidades">Novidades</Link>
        <Link href="/para-empresas">Para empresas</Link>
        <Link href="/para-prefeituras">Para prefeituras</Link>
        <Link href="/contato">Contato</Link>
        <Suspense
          fallback={
            <Link href="/entrar" className="sr-button sr-button-sm">
              Entrar
            </Link>
          }
        >
          <AccountLink className="sr-button sr-button-sm" />
        </Suspense>
      </nav>
    </header>
  );
}
